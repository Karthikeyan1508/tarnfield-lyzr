import { randomUUID } from "node:crypto"
import { isDeepStrictEqual } from "node:util"
import { version, type AgentRun } from "../agents/document.ts"
import {
  briefVersion,
  type BriefReport,
  type ReviewResult,
} from "../agents/brief.ts"
import { brokerVersion } from "../agents/broker.ts"
import type { Packet } from "../intake/model.ts"
import {
  agentMessage,
  citedValue,
  propertyTotals,
  type SourceDocument,
} from "./sources.ts"
import { verifyOutput } from "./document-agent.ts"
import { prepareBrief } from "./brief-agent.ts"
import { prepareBroker } from "./broker-agent.ts"
import { AgentError } from "./lyzr.ts"
import type { Stage } from "./superflow-graph.ts"

export const versions = {
  document: version,
  brief: briefVersion,
  broker: brokerVersion,
}
export type Previous = { document?: AgentRun; brief?: AgentRun<BriefReport> }

function requireMatch(ok: unknown): asserts ok {
  if (!ok) throw new AgentError("invalid_output")
}

// Derive the evidence the hosted gates must check, without putting review
// identifiers, staff data, notes, internal guide results or credentials on the wire.
function expectedRead(docs: SourceDocument[], packet: Packet) {
  const totals = docs.flatMap(propertyTotals)
  return {
    documents: docs.map((d) => ({
      id: d.id,
      kind: packet.attachments.find((a) => a.filename === d.filename)?.kind,
    })),
    facts: docs.flatMap((d) =>
      d.sources
        .filter((s) => s.field)
        .map((s) => ({
          field: s.field,
          sourceId: s.id,
          verbatim: citedValue(s),
        }))
    ),
    concerns:
      totals.length === 2 && totals[0].amountUSD !== totals[1].amountUSD
        ? totals.map(({ sourceId }) => ({ sourceId, reason: "conflicting" }))
        : [],
  }
}

export function prepareFlow(
  packet: Packet,
  docs: SourceDocument[],
  review: ReviewResult,
  prior: Previous = {}
) {
  const start: Stage = prior.brief
    ? "broker"
    : prior.document
      ? "brief"
      : "document"
  const ids = {
    document: prior.document?.runId ?? randomUUID(),
    brief: prior.brief?.runId ?? randomUUID(),
    broker: randomUUID(),
  }
  const expected = expectedRead(docs, packet)
  const read = prior.document ?? {
    runId: ids.document,
    version,
    report: verifyOutput(expected, docs, packet),
  }
  const writer = prepareBrief(read, packet, docs, review)
  const brief = prior.brief ?? {
    runId: ids.brief,
    version: briefVersion,
    report: writer.validate(writer.requiredPlan),
  }
  const broker = prepareBroker(read, brief, packet, docs, review)
  const messages = {
    document: agentMessage(docs),
    brief: writer.message,
    broker: broker.message,
  }
  const input = {
    start: "run-" + start,
    ...(prior.document ? {} : { document: messages.document, expected }),
    ...(prior.brief
      ? {}
      : {
          brief: writer.message,
          comparison: writer.comparison,
          checks: writer.requiredPlan.followUps,
        }),
    broker: broker.message,
  }
  // Never save the local expectations. Replay every validator with the real
  // agent outputs and verify the exact prompt at each boundary.
  function validate(outputs: Partial<Record<Stage, unknown>>) {
    const actualRead = prior.document ?? {
      ...read,
      report: verifyOutput(outputs.document, docs, packet),
    }
    const actualWriter = prepareBrief(actualRead, packet, docs, review)
    requireMatch(
      isDeepStrictEqual(
        JSON.parse(actualWriter.message),
        JSON.parse(messages.brief)
      )
    )
    const actualBrief = prior.brief ?? {
      ...brief,
      report: actualWriter.validate(outputs.brief),
    }
    const actualBroker = prepareBroker(
      actualRead,
      actualBrief,
      packet,
      docs,
      review
    )
    requireMatch(actualBroker.message === messages.broker)
    return {
      document: actualRead.report,
      brief: actualBrief.report,
      broker: actualBroker.validate(outputs.broker),
    }
  }
  return { start, ids, input, messages, validate }
}
