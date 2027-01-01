import { database, openReviewSQL, type Staff } from "./workspace.ts"
import { automationEnabled, processQueue, startFlow } from "./superflow-runs.ts"

// The queue marker belongs to the assistant who saved the evidence.
// A restart may retrieve a known automatic execution once, never replay
// a submission that might have reached the provider.
export async function workerBatch(send: typeof fetch = fetch) {
  if (!automationEnabled()) return 0
  const work = await database().query(`
 select r.id,st.id as actor,st.name,attempt.event is not null as recover
 from tarnfield.reviews r join tarnfield.audit_events q on q.review_id=r.id
 join tarnfield.staff st on st.id=q.actor_id and st.active and st.role='assistant'
 left join lateral (
   select a.event,a.occurred_at,a.detail->>'executionId' as execution,
    a.detail->>'versionId' as deployment,a.detail->>'code' as code,
    a.detail->>'trigger' as trigger,a.actor_id
   from tarnfield.audit_events a where a.review_id=r.id
   and (a.event like '%_agent_%' or a.event in ('superflow_progress','superflow_rejected'))
   order by a.id desc limit 1
 ) attempt on true
 where q.event in ('intake_reviewed','evidence_corrected') and q.detail->>'queueFlow'='true'
 and ${openReviewSQL}
 and (attempt.event is null or (
   attempt.trigger='automatic' and attempt.actor_id=st.id and attempt.execution is not null
   and attempt.deployment is not null and
   ((attempt.event='superflow_progress' and attempt.occurred_at <= now()-interval '5 minutes')
    or (attempt.event like '%_agent_failed' and attempt.code='unavailable'
        and attempt.occurred_at <= now()-interval '1 minute'))
 ))
 order by (attempt.event is null) desc,q.id limit 2`)
  const results = await Promise.allSettled(
    work.map(async (row) => {
      const staff: Staff = { id: row.actor, name: row.name, role: "assistant" }
      if (!row.recover) return processQueue(staff, row.id, send)
      await startFlow(row.id, staff, send, "recovery")
    })
  )
  if (results.some((item) => item.status === "rejected"))
    throw new Error("Worker batch interrupted")
  return work.length
}
