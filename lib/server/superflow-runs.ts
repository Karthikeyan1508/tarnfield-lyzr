import { createHash } from "node:crypto"
import { type DocumentReport } from "../agents/document.ts"
import type { BriefReport } from "../agents/brief.ts"
import type { BrokerReport } from "../agents/broker.ts"
import {
  openReviewSQL,
  database,
  IntakeFailure,
  lockSQL,
  type Staff,
} from "./workspace.ts"
import {
  errors,
  runQuery,
  runState,
  readReview,
  reservationSQL,
} from "./agent-runs.ts"
import { AgentError } from "./lyzr.ts"
import { flowConfig, executeFlow, type ExecutionRef } from "./superflow.ts"
import { stages, type Stage } from "./superflow-graph.ts"
import { prepareFlow, versions } from "./superflow-plan.ts"

async function snapshot(reviewId: string, staff: Staff) {
  if (staff.role !== "assistant")
    throw new IntakeFailure("Only assistants can start SuperFlow.")
  const config = flowConfig()
  // One snapshot prevents a status poll from straddling the three-report commit.
  const db = database()
  const [documents, briefs, brokers, [latest]] = await db.transaction(
    [
      ...stages.map((kind) => runQuery(db, reviewId, kind, versions[kind])),
      db.query(
        `select a.event,a.detail->>'queueFlow' as queued,
 (select max(id) from tarnfield.audit_events where review_id=$1 and event<>'case_assigned') as last_event_id,
 a.detail->>'executionId' as execution,a.detail->>'versionId' as deployment,
 a.detail->>'phase' as phase,a.detail->>'code' as code,
 a.detail->>'stage' as stage,a.detail->>'versionNumber' as version,
 a.occurred_at>now()-interval '5 minutes' as recent,
 origin.active and origin.role='assistant' as eligible
 from tarnfield.audit_events a join tarnfield.staff origin on origin.id=a.actor_id
 where a.review_id=$1 and
 (a.event in ('superflow_progress','superflow_rejected') or a.event like '%_agent_%'
 or a.event in ('intake_reviewed','evidence_corrected'))
 order by a.id desc limit 1`,
        [reviewId]
      ),
    ],
    { isolationLevel: "RepeatableRead", readOnly: true }
  )
  const state = <T>(kind: Stage, rows: typeof documents) =>
    runState<T>(rows[0], staff, kind, versions[kind], !!config)
  const doc = state<DocumentReport>("document", documents)
  const brief = state<BriefReport>("brief", briefs)
  const broker = state<BrokerReport>("broker", brokers)
  if (!doc.canRun)
    throw new IntakeFailure(
      "Refresh the inbox to check the current open review."
    )
  if (
    (brief.last && brief.last.report.documentRunId !== doc.last?.runId) ||
    (broker.last &&
      (broker.last.report.briefRunId !== brief.last?.runId ||
        broker.last.report.documentRunId !== doc.last?.runId))
  )
    throw new IntakeFailure(
      "The reports do not belong to the same run. Refresh the review."
    )
  const status = {
    configured: !!config,
    completed: [doc, brief, broker].filter((r) => r.last).length,
    pending: [doc, brief, broker].some((r) => r.pending),
    failed: [doc, brief, broker].some((r) => r.failed),
  }
  const recovery: ExecutionRef | undefined =
    !status.pending &&
    latest?.execution &&
    latest.deployment &&
    latest.stage === stages[status.completed] &&
    (latest.event === "superflow_progress" ||
      latest.event.endsWith("_started") ||
      (latest.event.endsWith("_failed") &&
        [
          "unavailable",
          "rate_limited",
          "credentials",
          "graph_changed",
        ].includes(latest.code)))
      ? {
          executionId: latest.execution,
          versionId: latest.deployment,
          versionNumber: Number(latest.version),
        }
      : undefined
  return {
    config,
    status,
    recovery,
    latest,
    prior: { document: doc.last ?? undefined, brief: brief.last ?? undefined },
  }
}
// Enqueue only at the time an assistant saves new, undecided evidence.
// The marker lives in the same transaction as the review. After a restart,
// an assistant session can recover their own never-started work.
export function automationEnabled() {
  return process.env.TARNFIELD_SUPERFLOW_AUTO === "1" && !!flowConfig()
}

export const waitingSQL = `q.event in ('intake_reviewed','evidence_corrected')
 and q.detail->>'queueFlow'='true' and ${openReviewSQL}
 and not exists(select from tarnfield.audit_events a where a.review_id=r.id
   and (a.event like '%_agent_started' or a.event='superflow_rejected'))`

export async function processQueue(
  staff: Staff,
  reviewId?: string,
  send: typeof fetch = fetch
) {
  if (staff.role !== "assistant" || !automationEnabled()) return
  const todo = await database().query(
    `select r.id from tarnfield.reviews r
 join tarnfield.audit_events q on q.review_id=r.id
 join tarnfield.staff st on st.id=q.actor_id and st.active and st.role='assistant'
 where q.actor_id=$1 and ($2::uuid is null or r.id=$2)
 and ${waitingSQL} order by q.id limit 3`,
    [staff.id, reviewId ?? null]
  )
  await Promise.all(
    todo.map(async ({ id }) => {
      try {
        await startFlow(id, staff, send, "automatic")
      } catch {
        // Failures after reservation are already logged by startFlow. Never
        // resubmit an uncertain provider request on a page reload.
        await database().query(
          `insert into tarnfield.audit_events(review_id,actor_id,event,detail)
       select r.id,$2,'superflow_rejected',jsonb_build_object('actor',st.name,'trigger','automatic','code','unreadable')
       from tarnfield.reviews r join tarnfield.audit_events q on q.review_id=r.id
       join tarnfield.staff st on st.id=q.actor_id
       where r.id=$1 and q.actor_id=$2 and ${waitingSQL}`,
          [id, staff.id]
        )
      }
    })
  )
}

// Return only operational metadata. Prompts, raw Lyzr responses, provider
// identifiers for agents and staff keys never enter this client projection.
export async function flowHistory(reviewId: string) {
  if (!/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/.test(reviewId))
    throw new IntakeFailure("Invalid review reference.")
  const rows = await database().query(
    `select r.revision,a.event,a.occurred_at as at,
 a.detail->>'actor' as actor,a.detail->>'trigger' as trigger,
 a.detail->>'phase' as phase,a.detail->>'stage' as stage,a.detail->>'code' as code,
 a.detail->>'executionId' as execution,a.detail->>'versionNumber' as version,
 a.detail->>'flowRunId' as run,a.occurred_at>now()-interval '5 minutes' as recent
 from tarnfield.reviews base join tarnfield.reviews r on r.submission_id=base.submission_id
 join tarnfield.audit_events a on a.review_id=r.id
 where base.id=$1 and (a.detail ? 'flowRunId' or a.event='superflow_rejected')
 order by a.id desc`,
    [reviewId]
  )
  return rows.map((row) => ({
    ...row,
    at: new Date(row.at).toISOString(),
    message: row.code ? (errors[row.code] ?? errors.unavailable) : null,
  }))
}

export async function flowStatus(reviewId: string, staff: Staff) {
  const { status, latest, recovery } = await snapshot(reviewId, staff)
  // Only a reservation expires. An unclaimed submission can outlive the host.
  const requested =
    automationEnabled() &&
    latest?.queued === "true" &&
    ["intake_reviewed", "evidence_corrected"].includes(latest.event)
  const queued = requested && !!latest.eligible
  const interrupted =
    !status.pending &&
    !queued &&
    status.completed < 3 &&
    latest &&
    (latest.event === "superflow_progress" ||
      latest.event.endsWith("_started") ||
      latest.event === "superflow_rejected" ||
      requested)
  return {
    ...status,
    queued,
    recoverable: !!recovery,
    pending: status.pending || queued,
    failed: status.failed || !!interrupted,
    version: latest?.version ?? null,
    phase: status.pending ? (latest?.phase ?? null) : null,
    stage: status.pending ? (latest?.stage ?? null) : null,
    message:
      queued && !latest.recent
        ? "Still queued. No execution has started. Check the worker in Workflows before taking further action."
        : requested && !queued
          ? "The original assistant is no longer eligible. Check the submission before starting a manual review."
          : recovery
            ? latest.code === "graph_changed"
              ? "Restore the original live deployment before recovering this execution."
              : "A previous execution may have finished. Retrieve its result without starting another run."
            : latest?.code
              ? (errors[latest.code] ?? errors.unavailable)
              : interrupted
                ? "The run was interrupted. Check the execution history before retrying."
                : null,
  }
}

// The first missing agent's reservation also prevents a parallel manual run.
// Subsequent stages require its completed report, which appears only when
// the whole batch commits. Reject late completions for a different reservation.
const finishSQL = `insert into tarnfield.audit_events(review_id,actor_id,event,detail)
 select r.id,st.id,e.event,e.detail from tarnfield.reviews r
 join tarnfield.staff st on st.id=$2 and st.active and st.role='assistant'
 cross join jsonb_to_recordset($3::jsonb) as e(event text,detail jsonb)
 where r.id=$1 and ${openReviewSQL}
 and (select a.id from tarnfield.audit_events a where a.review_id=r.id
   and a.event in ($4,$5,$6) and a.detail->>'version'=$7 order by a.id desc limit 1)=$8
 returning id`

export async function startFlow(
  reviewId: string,
  staff: Staff,
  send: typeof fetch = fetch,
  trigger: "manual" | "automatic" | "recovery" = "manual"
) {
  const automatic = trigger === "automatic"
  const { config, status, prior, recovery, latest } = await snapshot(
    reviewId,
    staff
  )
  if (
    status.completed === 3 ||
    status.pending ||
    (automatic && (status.failed || status.completed > 0))
  )
    return status
  if ((trigger === "recovery") !== !!recovery)
    throw new IntakeFailure(
      "The execution changed. Check the workflow status before continuing."
    )
  if (!config)
    throw new IntakeFailure(
      "Connect the three GPT-6 Sol agents and SuperFlow first."
    )
  const db = database()
  let plan: ReturnType<typeof prepareFlow>
  try {
    const { packet, docs, review } = await readReview(reviewId)
    plan = prepareFlow(packet, docs, review, prior)
  } catch {
    throw new IntakeFailure(
      "Could not verify the source packet for SuperFlow. Check the originals and use individual steps for unsupported evidence."
    )
  }
  const first = plan.start
  const meta = (kind: Stage) => ({
    version: versions[kind],
    runId: plan.ids[kind],
    actor: staff.name,
    agentId: config.agents[kind].id,
    model: config.agents[kind].model,
    flowRunId: plan.ids[first],
    trigger,
    stage: kind,
    inputDigest: createHash("sha256").update(plan.messages[kind]).digest("hex"),
  })
  const [, , reserved] = await db.transaction([
    db.query(lockSQL, [reviewId]),
    db.query("select pg_advisory_xact_lock(hashtextextended($1::text,0))", [
      reviewId,
    ]),
    // Compare the latest audit ID under the lock. A competing attempt may
    // already have failed while the originals were being downloaded.
    db.query(reservationSQL(first, automatic, true), [
      reviewId,
      staff.id,
      JSON.stringify({ ...meta(first), ...recovery }),
      versions[first],
      latest?.last_event_id ?? null,
    ]),
  ])
  if (!reserved.length) return flowStatus(reviewId, staff)

  const finish = async (events: { event: string; detail: object }[]) => {
    const prefix = first + "_agent_"
    const [, saved] = await db.transaction([
      db.query(lockSQL, [reviewId]),
      db.query(finishSQL, [
        reviewId,
        staff.id,
        JSON.stringify(events),
        prefix + "started",
        prefix + "completed",
        prefix + "failed",
        versions[first],
        reserved[0].id,
      ]),
    ])
    if (saved.length !== events.length)
      throw new IntakeFailure(
        "This review changed during the run. Refresh the inbox."
      )
  }
  let execution = recovery
  let result
  try {
    result = await executeFlow(
      config,
      plan,
      send,
      async (progress) => {
        const { executionId, versionId, versionNumber } = progress
        execution = { executionId, versionId, versionNumber }
        await finish([
          {
            event: "superflow_progress",
            detail: { ...meta(first), ...progress },
          },
        ])
      },
      recovery
    )
  } catch (e) {
    if (e instanceof IntakeFailure) throw e
    const code = e instanceof AgentError ? e.code : "unavailable"
    await finish([
      {
        event: first + "_agent_failed",
        detail: { ...meta(first), ...execution, code },
      },
    ])
    throw new IntakeFailure(errors[code] ?? errors.unavailable)
  }
  const { executionId, versionId, versionNumber, reports } = result
  // Keep persistence outside the network catch. A lost commit response must
  // never cause a failure event to mask a successfully saved report.
  await finish(
    stages.slice(status.completed).map((kind) => ({
      event: kind + "_agent_completed",
      detail: {
        ...meta(kind),
        executionId,
        versionId,
        versionNumber,
        report: reports[kind],
      },
    }))
  )
  return { ...status, completed: 3, failed: false, pending: false }
}
