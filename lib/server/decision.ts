import { z } from "zod"
import { isUnderwriter, type Decision } from "../decisions.ts"
import { database, lockSQL, IntakeFailure, type Staff } from "./workspace.ts"

const request = z.strictObject({
  reviewId: z.uuid(),
  action: z.enum(["quote", "decline", "refer"]),
  reason: z
    .string()
    .trim()
    .min(1)
    .max(1600)
    .refine((value) => !value.includes("\0")),
})

// Acquire the same submission lock used for corrections before checking
// the latest review in a fresh statement. The database trigger also checks
// authority, report age and guide exceptions and writes the audit event.
const insert = `with reviewer as (
  select id,name,role from tarnfield.staff
  where id=$2 and role=$3 and active and role in ('underwriter','senior','cuo')
  for share
)
insert into tarnfield.decisions(review_id,actor_id,actor_role,action,reason)
 select r.id,reviewer.id,reviewer.role,$4,$5
 from tarnfield.reviews r cross join reviewer
 where r.id=$1 and not exists (
    select from tarnfield.reviews newer
    where newer.submission_id=r.submission_id and newer.revision>r.revision
 ) and not exists(select from tarnfield.decisions where review_id=r.id)
 returning action,reason,actor_role as role,decided_at as at,(select name from reviewer) as actor`

const unavailable =
  "This review or your access has changed. Refresh the inbox before continuing."
const failures = new Map([
  ["Review superseded", unavailable],
  ["Underwriter required", unavailable],
  [
    "Review incomplete or expired",
    "Evidence is incomplete or expired. Ask an assistant to verify the source documents.",
  ],
  [
    "Guide exception requires referral",
    "A guide exception allows referral only.",
  ],
  [
    "Insufficient quoting authority",
    "Your current role cannot quote this property value.",
  ],
])

export async function recordDecision(
  raw: unknown,
  staff: Staff
): Promise<Decision> {
  if (!isUnderwriter(staff.role))
    throw new IntakeFailure("Only underwriting staff can record decisions.")
  const parsed = request.safeParse(raw)
  if (!parsed.success)
    throw new IntakeFailure(
      "Choose an outcome and enter a reason of 1–1,600 characters for this review."
    )
  const { reviewId, action, reason } = parsed.data
  const sql = database()
  try {
    const [, saved] = await sql.transaction([
      sql.query(lockSQL, [reviewId]),
      sql.query(insert, [reviewId, staff.id, staff.role, action, reason]),
    ])
    if (!saved.length) throw new IntakeFailure(unavailable)
    const row = saved[0]
    return {
      actorId: staff.id,
      events: [],
      action: row.action,
      reason: row.reason,
      actor: row.actor,
      role: row.role,
      at: new Date(row.at).toISOString(),
    }
  } catch (error) {
    const { code, message } = error as { code?: string; message: string }
    if (code === "23505") throw new IntakeFailure(unavailable)
    const failure = code === "P0001" && failures.get(message)
    if (failure) throw new IntakeFailure(failure)
    throw error
  }
}
