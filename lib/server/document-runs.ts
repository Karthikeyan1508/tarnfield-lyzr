import { randomUUID, createHash } from "node:crypto"
import { version, type AgentState, type AgentRun } from "../agents/document.ts"
import { database, download, IntakeFailure, type Staff } from "./workspace.ts"
import { AgentError, lyzrConfig, runDocumentAgent } from "./document-agent.ts"
import { readSources, agentMessage } from "./sources.ts"
import type { Packet } from "../intake/model.ts"

export const errors: Record<string, string> = {
  not_configured:
    "Connect the private Lyzr document agent on the server first.",
  unavailable:
    "The document reader could not finish. Check the connection and try again.",
  unreadable: "No readable text was available. Inspect the originals manually.",
  credentials: "Check the server’s Lyzr key and the agent’s access settings.",
  rate_limited: "Lyzr is temporarily limiting requests. Try again later.",
  invalid_output:
    "The response failed the source or format checks. Review the originals before trying again.",
}
const uuid = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/
export async function loadAgentState(
  reviewId: string,
  staff: Staff
): Promise<AgentState> {
  if (!uuid.test(reviewId)) throw new IntakeFailure("Invalid review reference.")
  const sql = database()
  const [row] = await sql.query(
    `select r.id,
 not exists(select from tarnfield.decisions where review_id=r.id)
 and not exists(select from tarnfield.reviews newer where newer.submission_id=r.submission_id and newer.revision>r.revision) as current_review,
 a.event,a.detail,a.occurred_at,a.occurred_at > now()-interval '5 minutes' as recent
 from tarnfield.reviews r left join lateral (
   select event,detail,occurred_at from tarnfield.audit_events
   where review_id=r.id and event in ('document_agent_started','document_agent_completed','document_agent_failed')
    and detail->>'version'=$2 order by id desc limit 1) a on true
 where r.id=$1`,
    [reviewId, version]
  )
  if (!row) throw new IntakeFailure("Review unavailable.")
  const last: AgentRun | null =
    row.event === "document_agent_completed"
      ? {
          version,
          runId: row.detail.runId,
          at: new Date(row.occurred_at).toISOString(),
          actor: row.detail.actor,
          model: row.detail.model,
          report: row.detail.report,
        }
      : null
  return {
    configured: !!lyzrConfig(),
    canRun: row.current_review && staff.role === "assistant",
    last,
    failed: row.event === "document_agent_failed",
    pending: row.event === "document_agent_started" && !!row.recent,
  }
}

// Serialize the reservation for a given review. The external API is called after the lock is released.
export const reserveSQL = `insert into tarnfield.audit_events(review_id,actor_id,event,detail)
 select r.id,$2,'document_agent_started',$3::jsonb from tarnfield.reviews r
 where r.id=$1 and not exists(select from tarnfield.decisions where review_id=r.id)
 and not exists(select from tarnfield.reviews newer where newer.submission_id=r.submission_id and newer.revision>r.revision)
 and not exists(
 select from tarnfield.audit_events a where a.review_id=r.id and a.detail->>'version'=$4
 and (a.event='document_agent_completed' or
 (a.event='document_agent_started' and a.occurred_at>now()-interval '5 minutes'
 and not exists(select from tarnfield.audit_events f where f.review_id=r.id and f.event='document_agent_failed' and f.detail->>'runId'=a.detail->>'runId'))))
 returning id`
export async function startRead(
  reviewId: string,
  staff: Staff
): Promise<AgentState> {
  if (staff.role !== "assistant")
    throw new IntakeFailure("Only assistants can run a document read.")
  const config = lyzrConfig()
  if (!config) throw new IntakeFailure(errors.not_configured)
  const before = await loadAgentState(reviewId, staff)
  if (!before.canRun) throw new IntakeFailure("This review is no longer open.")
  if (before.last || before.pending) return before
  const runId = randomUUID()
  const meta = {
    version,
    runId,
    actor: staff.name,
    agentId: config.id,
    model: config.model,
  }
  const db = database()
  const [, inserted] = await db.transaction([
    db.query("select pg_advisory_xact_lock(hashtextextended($1::text,0))", [
      reviewId,
    ]),
    db.query(reserveSQL, [reviewId, staff.id, JSON.stringify(meta), version]),
  ])
  if (!inserted.length) return loadAgentState(reviewId, staff)
  const record = async (event: string, data: object) =>
    database().query(
      "insert into tarnfield.audit_events(review_id,actor_id,event,detail) values($1,$2,$3,$4) returning occurred_at",
      [reviewId, staff.id, event, JSON.stringify({ ...meta, ...data })]
    )
  let report, inputDigest
  try {
    const rows = await database().query(
      `select r.packet,d.id,d.sha256
 from tarnfield.reviews r join tarnfield.documents d on d.submission_id=r.submission_id
 where r.id=$1`,
      [reviewId]
    )
    const packet = rows[0]?.packet as Packet
    if (!packet || !packet.attachments.length)
      throw new AgentError("unreadable")
    const files = await Promise.all(
      [...packet.attachments]
        .sort((a, b) => a.filename.localeCompare(b.filename))
        .map(async (attachment) => {
          const row = rows.find((d) => d.sha256 === attachment.hash)
          const bytes = row ? await download(row.id) : null
          if (!bytes) throw new AgentError("unreadable")
          return new File([new Uint8Array(bytes)], attachment.filename)
        })
    )
    const docs = await readSources(files)
    inputDigest = createHash("sha256").update(agentMessage(docs)).digest("hex")
    report = await runDocumentAgent(docs, packet, runId, config)
  } catch (e) {
    const code = e instanceof AgentError ? e.code : "unavailable"
    await record("document_agent_failed", { code, inputDigest })
    throw new IntakeFailure(errors[code] ?? errors.unavailable)
  }
  const [event] = await record("document_agent_completed", {
    report,
    inputDigest,
  })
  return {
    ...before,
    failed: false,
    pending: false,
    last: {
      runId,
      version,
      actor: staff.name,
      at: new Date(event.occurred_at).toISOString(),
      model: config.model,
      report,
    },
  }
}
