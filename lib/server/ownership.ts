import { z } from "zod"
import {
  database,
  lockSQL,
  openReviewSQL,
  listInbox,
  IntakeFailure,
  ownerEventsSQL,
  type Staff,
} from "./workspace.ts"

export function caseOwners() {
  return database().query(
    "select id,name,role from tarnfield.staff where active and role in ('underwriter','senior','cuo') order by name,id"
  )
}
const payload = z.strictObject({
  reviewId: z.uuid(),
  assignmentId: z
    .string()
    .regex(/^[1-9][0-9]{0,18}$/)
    .nullable(),
  ownerId: z.uuid().nullable(),
  reason: z
    .string()
    .trim()
    .min(1)
    .max(1600)
    .refine((text) => !text.includes("\0")),
})

// Read the latest handoff under the same submission lock as a correction
// or decision. Never trust the displayed owner, actor or role.
const append = `with people as (
 select id,role,name from tarnfield.staff where active and id in ($2::uuid,$5::uuid) for share
)
insert into tarnfield.audit_events(review_id,actor_id,event,detail)
select r.id,a.id,'case_assigned',jsonb_build_object(
 'actor',a.name,'role',a.role,'owner',target.name,'ownerId',target.id,
 'ownerRole',target.role,'reason',$6::text,'revision',r.revision)
from tarnfield.reviews r
join people a on a.id=$2 and a.role=$3
left join people target on target.id=$5 and target.role in ('underwriter','senior','cuo')
left join lateral (${ownerEventsSQL} order by e.id desc limit 1) prior on true
where r.id=$1 and ${openReviewSQL}
 and prior.id::text is not distinct from $4::text
 and ($5::uuid is null or target.id is not null)
 and prior.detail->>'ownerId' is distinct from target.id::text
 and (a.role in ('assistant','senior','cuo') or
   (a.role='underwriter' and (prior.detail->>'ownerId'=a.id::text
    or (prior.detail->>'ownerId' is null and target.id=a.id))))
returning id`

export async function saveOwner(input: unknown, staff: Staff) {
  const parsed = payload.safeParse(input)
  if (!parsed.success)
    throw new IntakeFailure(
      "Choose an owner or release the case and provide a reason of up to 1,600 characters."
    )
  const { reviewId, assignmentId, ownerId, reason } = parsed.data
  const sql = database()
  const [locked, saved] = await sql.transaction([
    sql.query(lockSQL, [reviewId]),
    sql.query(append, [
      reviewId,
      staff.id,
      staff.role,
      assignmentId,
      ownerId,
      reason,
    ]),
  ])
  if (!saved.length)
    throw new IntakeFailure(
      "Assignment unavailable. Refresh the inbox and check the owner, case status and staff permissions."
    )
  const [record] = await listInbox(locked[0].id)
  return record
}
