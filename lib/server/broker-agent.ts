import { isDeepStrictEqual } from "node:util"
import {
  brokerSchema,
  type BrokerPlan,
  type BrokerReport,
} from "../agents/broker.ts"
import {
  briefVersion,
  type BriefReport,
  type ReviewResult,
  type Reading,
} from "../agents/brief.ts"
import type { AgentRun } from "../agents/document.ts"
import type { Packet } from "../intake/model.ts"
import { prepareBrief } from "./brief-agent.ts"
import { AgentError } from "./lyzr.ts"
import type { SourceDocument } from "./sources.ts"

export function brokerConfig() {
  const id = process.env.LYZR_BROKER_AGENT_ID?.trim()
  const key = process.env.LYZR_API_KEY?.trim()
  const model = process.env.LYZR_BROKER_MODEL?.trim()
  if (
    !id ||
    !key ||
    model !== "gpt-6-sol" ||
    [process.env.LYZR_DOCUMENT_AGENT_ID, process.env.LYZR_BRIEF_AGENT_ID].some(
      (x) => x?.trim() === id
    )
  )
    return null
  return { id, key, model }
}

function check(ok: unknown): asserts ok {
  if (!ok) throw new AgentError("invalid_output")
}

type Evidence = {
  topic: BrokerPlan["requests"][number]["topic"]
  alternatives: string[]
  citations: Reading[]
}
const dollars = new Intl.NumberFormat("en-US", {
  style: "currency",
  currency: "USD",
  maximumFractionDigits: 0,
})

// The model can choose wording and order. Only supported broker questions
// can be rendered. A check for staff alone never authorizes a request.
function eligible(brief: BriefReport, packet: Packet, review: ReviewResult) {
  const items: Evidence[] = []
  const section = (topic: string) =>
    brief.sections.find((s) => s.topic === topic)?.citations
  const property = section("property")
  if (
    brief.followUps.some((f) => f.action === "reconcile_property") &&
    property &&
    packet.applicationUSD !== null &&
    packet.scheduleUSD !== null &&
    packet.applicationUSD !== packet.scheduleUSD
  ) {
    const app = dollars.format(packet.applicationUSD)
    const schedule = dollars.format(packet.scheduleUSD)
    items.push({
      topic: "property",
      citations: property,
      alternatives: [
        "The application lists " +
          app +
          " in property value and the schedule lists " +
          schedule +
          ". Could you confirm the correct total in writing and provide a corrected document?",
        "Please confirm the correct property value in writing. The application shows " +
          app +
          " and the schedule shows " +
          schedule +
          ". Please send a revised copy of the document that needs correcting.",
      ],
    })
  }
  const issues = new Set(review.issues)
  if (
    issues.has("MISSING_LOSS_RUNS") &&
    !packet.attachments.some((a) => a.kind === "loss") &&
    packet.claimCount === null
  ) {
    items.push({
      topic: "loss_history",
      citations: [],
      alternatives: [
        "Could you provide a current loss history covering five continuous years, including any years without claims?",
        "Please send five continuous years of current loss runs, including confirmation of any claim-free years.",
      ],
    })
  }
  const history = section("loss")
  if (
    history &&
    (issues.has("STALE_LOSS_REPORT") || issues.has("SHORT_LOSS_PERIOD"))
  ) {
    items.push({
      topic: "loss_history",
      citations: history,
      alternatives: [
        "Could you send an updated loss report covering five continuous years and issued within the last 90 days?",
        "Please provide five continuous years of loss history in a report issued within the past 90 days.",
      ],
    })
  }
  return items
}

export function prepareBroker(
  read: Pick<AgentRun, "runId" | "version" | "report">,
  brief: Pick<AgentRun<BriefReport>, "runId" | "version" | "report">,
  packet: Packet,
  docs: SourceDocument[],
  review: ReviewResult
) {
  check(
    brief.version === briefVersion && brief.report.documentRunId === read.runId
  )
  // Replay both validators against this review, including the original files.
  const input = prepareBrief(read, packet, docs, review)
  const report = input.validate({
    sections: brief.report.sections.map((s) => ({
      topic: s.topic,
      sourceIds: s.citations.map((f) => f.sourceId),
    })),
    propertyComparison: input.comparison,
    followUps: brief.report.followUps.map((f) => f.action),
  })
  check(isDeepStrictEqual(report, brief.report))
  const items = eligible(report, packet, review)
  const internalChecks = report.followUps.some(
    (f) =>
      f.action !== "reconcile_property" ||
      !items.some((item) => item.topic === "property")
  )
  const message = JSON.stringify({
    evidence: items.map(({ topic, alternatives, citations }) => ({
      topic,
      alternatives,
      sourceIds: citations.map((f) => f.sourceId),
    })),
    internalChecks,
  })
  function validate(raw: unknown): BrokerReport {
    const result = brokerSchema.safeParse(raw)
    check(result.success)
    const { outcome, requests, subject } = result.data
    const expectedSubject =
      items.length === 0
        ? ""
        : items.length > 1
          ? "Submission follow-up"
          : items[0].topic === "property"
            ? "Property value confirmation"
            : "Loss history request"
    check(
      outcome === (items.length ? "draft" : "no_draft") &&
        subject === expectedSubject
    )
    check(
      requests.length === items.length &&
        new Set(requests.map((r) => r.topic)).size === items.length
    )
    const citations = requests.flatMap((r) => {
      const source = items.find((item) => item.topic === r.topic)
      check(
        source &&
          source.alternatives.includes(r.sentence) &&
          isDeepStrictEqual(
            r.sourceIds,
            source.citations.map((f) => f.sourceId)
          )
      )
      return source.citations
    })
    const suffix = /^TF-\d{1,12}$/.test(packet.reference)
      ? " · " + packet.reference
      : ""
    return {
      documentRunId: read.runId,
      briefRunId: brief.runId,
      citations,
      internalChecks,
      draft:
        outcome === "no_draft"
          ? null
          : {
              topics: requests.map((r) => r.topic),
              subject: subject + suffix,
              body: [
                "Hello,",
                ...requests.map((r) => r.sentence),
                "Thank you,\nTarnfield Underwriting",
              ].join("\n\n"),
            },
    }
  }
  return { message, validate }
}
