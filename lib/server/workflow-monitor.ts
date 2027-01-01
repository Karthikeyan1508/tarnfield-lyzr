import { database, openReviewSQL } from "./workspace.ts"
import { scanHealth, timestamp } from "./worker-signal.ts"
import { errors } from "./agent-runs.ts"
import { automationEnabled, waitingSQL } from "./superflow-runs.ts"

// Start from attempts, never from completed stages. A three-report commit
// must count once. Unclaimed queue markers disappear on first reservation.
export const workflowActivitySQL = `attempts as (
 select q.id, q.review_id, q.actor_id, q.occurred_at, q.event,
 q.detail->>'flowRunId' as run, q.detail->>'trigger' as trigger,
 r.submission_id, r.revision, (${openReviewSQL}) as eligible
 from tarnfield.audit_events q join tarnfield.reviews r on r.id=q.review_id
 where (q.event like '%_agent_started' and q.detail ? 'flowRunId')
 or q.event='superflow_rejected' or (${waitingSQL})
 ), activity as (
 select a.id::text as id, s.id as submission,s.number,s.reference,s.applicant,a.revision,
 a.occurred_at as started, coalesce(last_event.occurred_at,a.occurred_at) as updated,
 coalesce(a.trigger,'automatic') as trigger, st.name as actor,
 last_event.version, last_event.code,
 case when a.event='superflow_rejected' then 'failed'
 when a.run is null then case when st.active and st.role='assistant' then 'queued' else 'interrupted' end
 when last_event.event like '%_completed' then 'completed'
 when last_event.event like '%_failed' then 'failed'
 when not a.eligible or a.occurred_at<=now()-interval '5 minutes' then 'interrupted'
 else 'running' end as status,
 last_event.phase
 from attempts a join tarnfield.submissions s on s.id=a.submission_id
 join tarnfield.staff st on st.id=a.actor_id
 left join lateral (
   select e.event,e.occurred_at,e.detail->>'versionNumber' as version,e.detail->>'phase' as phase,e.detail->>'code' as code
   from tarnfield.audit_events e where e.review_id=a.review_id
   and (e.detail->>'flowRunId'=a.run or e.id=a.id)
   order by e.id desc limit 1
 ) last_event on true
 )`

export async function workflowMonitor() {
  const rows = await database().query(`
 with ${workflowActivitySQL}
 select *,now() as observed from activity
 order by (status in ('running','queued')) desc, updated desc, id::bigint desc limit 101`)
  const worker =
    process.env.TARNFIELD_EXTERNAL_WORKER === "1"
      ? "external"
      : process.env.TARNFIELD_LOCAL_WORKER
        ? "local"
        : "request"
  const automatic = automationEnabled()
  const local = automatic && worker === "local"
  const [checked, checking, failed] = local
    ? await Promise.all([
        timestamp("checked"),
        timestamp("checking"),
        timestamp("failed"),
      ])
    : [null, null, null]
  return {
    automatic,
    worker,
    checked,
    health: local
      ? scanHealth(checked, checking, failed, process.uptime(), Date.now())
      : null,
    limited: rows.length > 100,
    runs: rows.slice(0, 100).map((row) => {
      const start = new Date(row.started)
      const end = new Date(
        ["running", "queued"].includes(row.status) ? row.observed : row.updated
      )
      return {
        id: row.id,
        submission: row.submission,
        inboxId: "IN-" + row.number,
        name: row.applicant,
        reference: row.reference,
        revision: row.revision,
        status: row.status,
        trigger: row.trigger,
        actor: row.actor,
        version: row.version,
        started: start.toISOString(),
        seconds:
          row.status === "interrupted"
            ? null
            : Math.max(0, Math.round((end.getTime() - start.getTime()) / 1000)),
        note: row.code
          ? (errors[row.code] ?? errors.unavailable)
          : row.status === "interrupted"
            ? "Check the case history before retrying."
            : row.phase === "validating"
              ? "Validating reports"
              : null,
      }
    }),
  }
}
