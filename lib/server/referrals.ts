import { z } from "zod"
import { guide } from "../../reference/appetite.ts"
import {
  database,
  decisionReviewSQL,
  latestReviewSQL,
  IntakeFailure,
  listInbox,
  lockSQL,
  type Staff,
} from "./workspace.ts"

const fields = {
  reviewId: z.uuid(),
  reason: z
    .string()
    .trim()
    .min(1)
    .max(1600)
    .refine((text) => !text.includes("\0")),
}
const id = z.string().regex(/^[1-9]\d{0,18}$/)
const request = z.union([
  z.strictObject({
    ...fields,
    assignmentId: id.nullable(),
    assigneeId: z.uuid(),
  }),
  z.strictObject({
    ...fields,
    assignmentId: id,
    action: z.enum(["quote", "decline"]),
  }),
])

export async function referralReviewers() {
  return database().query(
    "select id,name,role from tarnfield.staff where active and role in ('senior','cuo') order by name,id"
  )
}

// After locking the submission, compare the last assignment with the one the
// operator saw. An intervening reassignment invalidates even the same recipient.
const append = `with people as (
 select id,name,role from tarnfield.staff where active and id in ($2::uuid,$6::uuid) for share
), pending as (
 select d.review_id as id,r.id as evidence_id,r.revision,r.packet,r.result,d.actor_id,prior.detail->>'assigneeId' as assigned
 from tarnfield.reviews r
 join tarnfield.decisions d on d.review_id=${decisionReviewSQL} and d.action='refer'
 left join lateral (select id,detail from tarnfield.audit_events
    where review_id=d.review_id and event='referral_assigned' order by id desc limit 1) prior on true
 where r.id=$1 and prior.id::text is not distinct from $4::text
 and ${latestReviewSQL}
 and not exists(select from tarnfield.audit_events where review_id=d.review_id and event='referral_resolved')
)
insert into tarnfield.audit_events(review_id,actor_id,event,detail)
select p.id,a.id,case when target.id is null then 'referral_resolved' else 'referral_assigned' end,
 jsonb_build_object('actor',a.name,'role',a.role,'reason',$5::text,'assignmentId',$4::text,
   'evidenceReviewId',p.evidence_id,'revision',p.revision)
 || case when target.id is null then jsonb_build_object('action',$7::text)
    else jsonb_build_object('assigneeId',target.id,'assignee',target.name,'assigneeRole',target.role) end
from pending p
join people a on a.id=$2 and a.role=$3 and a.role in ('underwriter','senior','cuo')
left join people target on target.id=$6
where (
 $6 is not null and target.role in ('senior','cuo') and target.id<>p.actor_id
 and target.id::text is distinct from p.assigned
 and (a.id=p.actor_id or a.role in ('senior','cuo'))
) or (
 $6 is null and a.role in ('senior','cuo') and a.id<>p.actor_id and a.id::text=p.assigned
 and p.result->>'finding'<>'HOLD' and jsonb_array_length(p.result->'issues')=0
 and ((now() at time zone 'America/New_York')::date-(p.packet#>>'{lossPeriod,issued}')::date) between 0 and 90
 and ($7='decline' or ($7='quote'
   and (p.packet->>'coverage'='gl' or (p.result->>'propertyUSD')::bigint>0)
   and (a.role='cuo' or coalesce((p.result->>'propertyUSD')::bigint,0)<=$8::bigint)))
)
returning id`

export async function saveReferral(raw: unknown, staff: Staff) {
  const parsed = request.safeParse(raw)
  if (!parsed.success)
    throw new IntakeFailure(
      "Choose a reviewer or outcome and enter a reason of 1–1,600 characters."
    )
  const change = parsed.data
  const sql = database()
  const [locked, saved] = await sql.transaction([
    sql.query(lockSQL, [change.reviewId]),
    sql.query(append, [
      change.reviewId,
      staff.id,
      staff.role,
      change.assignmentId,
      change.reason,
      "assigneeId" in change ? change.assigneeId : null,
      "action" in change ? change.action : null,
      guide.seniorLimit,
    ]),
  ])
  if (!saved.length)
    throw new IntakeFailure(
      "Referral unavailable. Refresh the inbox and check the assignment, evidence dates and reviewer authority."
    )
  const [updated] = await listInbox(locked[0].id)
  return updated.remote.decision
}
