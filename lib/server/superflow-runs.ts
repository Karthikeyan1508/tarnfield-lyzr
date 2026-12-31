import { createHash } from "node:crypto"
import { type DocumentReport } from "../agents/document.ts"
import type { BriefReport } from "../agents/brief.ts"
import type { BrokerReport } from "../agents/broker.ts"
import { database, IntakeFailure, lockSQL, type Staff } from "./workspace.ts"
import { errors, loadRun, readReview, reservationSQL } from "./agent-runs.ts"
import { AgentError } from "./lyzr.ts"
import { flowConfig, executeFlow } from "./superflow.ts"
import { stages, type Stage } from "./superflow-graph.ts"
import { prepareFlow, versions } from "./superflow-plan.ts"

async function snapshot(reviewId: string, staff: Staff) {
  if (staff.role !== "assistant")
    throw new IntakeFailure("Only assistants can start SuperFlow.")
  const config = flowConfig()
  const state = <T>(kind: Stage) =>
    loadRun<T>(
      { kind, version: versions[kind], config: config?.agents[kind] ?? null },
      reviewId,
      staff
    )
  const [doc, brief, broker] = await Promise.all([
    state<DocumentReport>("document"),
    state<BriefReport>("brief"),
    state<BrokerReport>("broker"),
  ])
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
  return {
    config,
    status,
    prior: { document: doc.last ?? undefined, brief: brief.last ?? undefined },
  }
}
export async function flowStatus(reviewId: string, staff: Staff) {
  return (await snapshot(reviewId, staff)).status
}

// The first missing agent's reservation also prevents a parallel manual run.
// Subsequent stages require its completed report, which appears only when
// the whole batch commits. Reject late completions for a different reservation.
const finishSQL = `insert into tarnfield.audit_events(review_id,actor_id,event,detail)
 select r.id,st.id,e.event,e.detail from tarnfield.reviews r
 join tarnfield.staff st on st.id=$2 and st.active and st.role='assistant'
 cross join jsonb_to_recordset($3::jsonb) as e(event text,detail jsonb)
 where r.id=$1 and not exists(select from tarnfield.decisions where review_id=r.id)
 and not exists(select from tarnfield.reviews newer where newer.submission_id=r.submission_id and newer.revision>r.revision)
 and (select a.id from tarnfield.audit_events a where a.review_id=r.id
   and a.event in ($4,$5,$6) and a.detail->>'version'=$7 order by a.id desc limit 1)=$8
 returning id`

export async function startFlow(
  reviewId: string,
  staff: Staff,
  send: typeof fetch = fetch
) {
  const { config, status, prior } = await snapshot(reviewId, staff)
  if (status.completed === 3 || status.pending) return status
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
    inputDigest: createHash("sha256").update(plan.messages[kind]).digest("hex"),
  })
  const [, , reserved] = await db.transaction([
    db.query(lockSQL, [reviewId]),
    db.query("select pg_advisory_xact_lock(hashtextextended($1::text,0))", [
      reviewId,
    ]),
    db.query(reservationSQL(first), [
      reviewId,
      staff.id,
      JSON.stringify(meta(first)),
      versions[first],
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
  let result
  try {
    result = await executeFlow(config, plan, send)
  } catch (e) {
    const code = e instanceof AgentError ? e.code : "unavailable"
    await finish([
      { event: first + "_agent_failed", detail: { ...meta(first), code } },
    ])
    throw new IntakeFailure(errors[code] ?? errors.unavailable)
  }
  const { executionId, reports } = result
  // Keep persistence outside the network catch. A lost commit response must
  // never cause a failure event to mask a successfully saved report.
  await finish(
    stages.slice(status.completed).map((kind) => ({
      event: kind + "_agent_completed",
      detail: { ...meta(kind), executionId, report: reports[kind] },
    }))
  )
  return { ...status, completed: 3, failed: false, pending: false }
}
