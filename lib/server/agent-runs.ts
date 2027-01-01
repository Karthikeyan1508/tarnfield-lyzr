import { randomUUID, createHash } from "node:crypto"
import type { AgentState, AgentRun } from "../agents/document.ts"
import type { ReviewResult } from "../agents/brief.ts"
import type { Packet } from "../intake/model.ts"
import {
  openReviewSQL,
  database,
  download,
  IntakeFailure,
  type Staff,
} from "./workspace.ts"
import { AgentError, infer, type LyzrConfig } from "./lyzr.ts"
import { readSources, type SourceDocument } from "./sources.ts"

type Kind = "document" | "brief" | "broker"
type Definition<T> = {
  kind: Kind
  version: string
  config: LyzrConfig | null
  prepare: (
    packet: Packet,
    docs: SourceDocument[],
    review: ReviewResult
  ) => { message: string; validate: (raw: unknown) => T }
}
export const errors: Record<string, string> = {
  graph_changed:
    "Deploy the reviewed SuperFlow version in Studio before running this case.",
  unconfirmed:
    "Lyzr did not confirm a start. Check Studio before retrying to avoid a second charge.",
  flow_failed:
    "SuperFlow stopped before all checks passed. No new reports were saved. Review the source files or use the individual steps.",
  not_configured: "Connect this Lyzr agent on the server first.",
  unavailable:
    "The agent could not finish. Check the connection and try again.",
  unreadable: "No readable text was available. Inspect the originals manually.",
  credentials: "Check the server’s Lyzr key and the agent’s access settings.",
  rate_limited: "Lyzr is temporarily limiting requests. Try again later.",
  invalid_output:
    "The response failed the source or format checks. Review the originals before trying again.",
}
const uuid = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/
export async function loadRun<T>(
  { kind, version, config }: Pick<Definition<T>, "kind" | "version" | "config">,
  reviewId: string,
  staff: Staff,
  sql?: ReturnType<typeof database>
): Promise<AgentState<T>> {
  const [row] = await runQuery(sql ?? database(), reviewId, kind, version)
  return runState<T>(row, staff, kind, version, !!config)
}

export function runQuery(
  sql: ReturnType<typeof database>,
  reviewId: string,
  kind: Kind,
  version: string
) {
  if (!uuid.test(reviewId)) throw new IntakeFailure("Invalid review reference.")
  return sql.query(
    `select r.id,
 ${openReviewSQL} as current_review,
 a.event,a.detail,a.occurred_at,a.occurred_at > now()-interval '5 minutes' as recent
 from tarnfield.reviews r left join lateral (
   select event,detail,occurred_at from tarnfield.audit_events
   where review_id=r.id and event in ('${kind}_agent_started','${kind}_agent_completed','${kind}_agent_failed')
    and detail->>'version'=$2 order by id desc limit 1) a on true
 where r.id=$1`,
    [reviewId, version]
  )
}
export function runState<T>(
  row: Awaited<ReturnType<typeof runQuery>>[number],
  staff: Staff,
  kind: Kind,
  version: string,
  configured: boolean
): AgentState<T> {
  if (!row) throw new IntakeFailure("Review unavailable.")
  const last: AgentRun<T> | null =
    row.event === `${kind}_agent_completed`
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
    configured,
    canRun: row.current_review && staff.role === "assistant",
    last,
    failed: row.event === `${kind}_agent_failed`,
    pending: row.event === `${kind}_agent_started` && !!row.recent,
  }
}

// Serialize the reservation for a given review. The external API is called after the lock is released.
export const reservationSQL = (
  kind: Kind,
  automatic = false,
  compareAttempt = false
) => `insert into tarnfield.audit_events(review_id,actor_id,event,detail)
 select r.id,$2,'${kind}_agent_started',$3::jsonb from tarnfield.reviews r
 where r.id=$1 and ${openReviewSQL}
 ${compareAttempt ? "and $5::bigint is not distinct from (select max(id) from tarnfield.audit_events where review_id=r.id and event<>'case_assigned')" : ""}
 and exists(select from tarnfield.staff where id=$2 and active and role='assistant')
 ${automatic ? "and not exists(select from tarnfield.audit_events where review_id=r.id and (event like '%_agent_started' or event='superflow_rejected'))" : ""}
 and not exists(
 select from tarnfield.audit_events a where a.review_id=r.id and a.detail->>'version'=$4
 and (a.event='${kind}_agent_completed' or
 (a.event='${kind}_agent_started' and a.occurred_at>now()-interval '5 minutes'
 and not exists(select from tarnfield.audit_events f where f.review_id=r.id and f.event='${kind}_agent_failed' and f.detail->>'runId'=a.detail->>'runId'))))
 returning id`

export async function readReview(reviewId: string) {
  const rows = await database().query(
    `select r.packet,r.result,d.id,d.sha256
 from tarnfield.reviews r join tarnfield.documents d on d.submission_id=r.submission_id
 where r.id=$1`,
    [reviewId]
  )
  const packet = rows[0]?.packet as Packet
  if (!packet || !packet.attachments.length) throw new AgentError("unreadable")
  const files = await Promise.all(
    [...packet.attachments]
      .sort((a, b) => a.filename.localeCompare(b.filename))
      .map(async (attachment) => {
        const row = rows.find((d) => d.sha256 === attachment.hash)
        const bytes = row ? await download(row.id) : null
        if (
          !bytes ||
          createHash("sha256").update(bytes).digest("hex") !== attachment.hash
        )
          throw new AgentError("unreadable")
        return new File([new Uint8Array(bytes)], attachment.filename)
      })
  )
  const docs = await readSources(files)

  if (!docs.some((d) => d.sources.length)) throw new AgentError("unreadable")
  return { packet, docs, review: rows[0].result as ReviewResult }
}

export async function runOnce<T>(
  agent: Definition<T>,
  reviewId: string,
  staff: Staff
): Promise<AgentState<T>> {
  if (staff.role !== "assistant")
    throw new IntakeFailure("Only assistants can run an agent.")
  const { kind, version, config } = agent
  if (!config) throw new IntakeFailure(errors.not_configured)
  const before = await loadRun<T>(agent, reviewId, staff)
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
    db.query(reservationSQL(kind), [
      reviewId,
      staff.id,
      JSON.stringify(meta),
      version,
    ]),
  ])
  if (!inserted.length) return loadRun<T>(agent, reviewId, staff)
  const record = async (event: string, data: object) =>
    database().query(
      "insert into tarnfield.audit_events(review_id,actor_id,event,detail) values($1,$2,$3,$4) returning occurred_at",
      [reviewId, staff.id, event, JSON.stringify({ ...meta, ...data })]
    )
  let report, inputDigest
  try {
    const { packet, docs, review } = await readReview(reviewId)
    const input = agent.prepare(packet, docs, review)
    inputDigest = createHash("sha256").update(input.message).digest("hex")
    report = input.validate(await infer(input.message, runId, config))
  } catch (e) {
    const code = e instanceof AgentError ? e.code : "unavailable"
    await record(kind + "_agent_failed", { code, inputDigest })
    throw new IntakeFailure(errors[code] ?? errors.unavailable)
  }
  const [event] = await record(kind + "_agent_completed", {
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
