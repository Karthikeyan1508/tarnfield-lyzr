import { isDeepStrictEqual } from "node:util"
import {
  briefSchema,
  type BriefReport,
  type Reading,
  type ReviewResult,
  type Topic,
} from "../agents/brief.ts"
import { version, type AgentRun, type Field } from "../agents/document.ts"
import { amount } from "../intake/reader.ts"
import type { Packet } from "../intake/model.ts"
import { verifyOutput } from "./document-agent.ts"
import { AgentError } from "./lyzr.ts"
import type { SourceDocument } from "./sources.ts"

export function briefConfig() {
  const id = process.env.LYZR_BRIEF_AGENT_ID?.trim()
  const key = process.env.LYZR_API_KEY?.trim()
  if (!id || !key || id === process.env.LYZR_DOCUMENT_AGENT_ID?.trim())
    return null
  return {
    id,
    key,
    model:
      process.env.LYZR_BRIEF_MODEL?.trim() || "Unspecified in Studio settings",
  }
}

function check(condition: unknown): asserts condition {
  if (!condition) throw new AgentError("invalid_output")
}

function sameIds(actual: string[], expected: string[]) {
  return (
    actual.length === expected.length &&
    new Set(actual).size === expected.length &&
    expected.every((id) => actual.includes(id))
  )
}

// Only the server may supply prose, amounts and document locations. The agent
// prioritizes topics, chooses supporting context and identifies follow-up work.
export function prepareBrief(
  run: Pick<AgentRun, "runId" | "version" | "report">,
  packet: Packet,
  docs: SourceDocument[],
  review: ReviewResult
) {
  check(run.version === version)
  const { documents, facts, concerns, warnings } = run.report
  const original = verifyOutput(
    {
      documents: documents.map(({ id, kind }) => ({ id, kind })),
      facts: facts.map(({ field, sourceId, verbatim }) => ({
        field,
        sourceId,
        verbatim,
      })),
      concerns: concerns.map(({ reason, sourceId }) => ({ reason, sourceId })),
    },
    docs,
    packet
  )
  check(isDeepStrictEqual(original, run.report))
  const candidates = facts.filter((f) => !f.match)
  const supported = facts.filter((f) => f.match)
  const find = (field: Field) => supported.find((f) => f.field === field)
  const application = find("application_tiv_usd")
  const schedule = find("schedule_tiv_usd")
  const propertyUSD = {
    application: application ? amount(application.verbatim) : null,
    schedule: schedule ? amount(schedule.verbatim) : null,
  }
  const comparison =
    propertyUSD.application === null || propertyUSD.schedule === null
      ? "unconfirmed"
      : propertyUSD.application === propertyUSD.schedule
        ? "equal"
        : "different"
  const conflict = review.issues.includes("VALUE_CONFLICT")
  const gaps = [
    ...review.issues
      .filter((i) => i !== "VALUE_CONFLICT")
      .map((i) => i.replaceAll("_", " ")),
    ...warnings.filter(
      (w) => !conflict || !w.startsWith("The application and schedule differ.")
    ),
    ...concerns
      .filter(
        (c) =>
          !(
            (conflict || packet.confirmation) &&
            c.reason === "conflicting" &&
            (c.sourceId === application?.sourceId ||
              c.sourceId === schedule?.sourceId)
          )
      )
      .map((c) => c.reason + " · " + c.filename + " · " + c.location),
  ]
  const sections: BriefReport["sections"] = []
  function add(
    topic: Topic,
    fields: Field[],
    sentence: (...values: string[]) => string
  ) {
    const citations: Reading[] = []
    for (const field of fields) {
      const f = find(field)
      if (!f) return
      citations.push(f)
    }
    sections.push({
      topic,
      sentence: sentence(...citations.map((f) => f.verbatim)),
      citations,
    })
  }
  add(
    "request",
    ["legal_name", "operation", "coverage", "effective_date"],
    (name, op, coverage, date) =>
      name + " (" + op + ") requests " + coverage + " effective " + date + "."
  )
  add("property", ["application_tiv_usd", "schedule_tiv_usd"], (app, sov) =>
    comparison === "equal"
      ? "The application and schedule both show " + app + " in property value."
      : "The application shows " +
        app +
        " in property value. The schedule shows " +
        Number(amount(sov)).toLocaleString("en-US", {
          style: "currency",
          currency: "USD",
          maximumFractionDigits: 0,
        }) +
        "."
  )
  add(
    "liability",
    ["gl_per_occurrence_usd"],
    (limit) =>
      "The requested general liability limit is " + limit + " per occurrence."
  )
  add(
    "loss",
    ["claims_count", "loss_window", "loss_issued"],
    (count, period, issued) =>
      "The report issued " +
      issued +
      " lists " +
      count +
      (count === "1" ? " claim" : " claims") +
      " for " +
      period +
      "."
  )
  add(
    "construction",
    ["construction"],
    (value) => "The application lists " + value + " construction."
  )
  add(
    "revenue",
    ["annual_revenue_usd"],
    (value) => "The application lists annual revenue of " + value + "."
  )
  const choices = sections.map(({ topic, citations }) => ({
    topic,
    required: topic !== "construction" && topic !== "revenue",
    sourceIds: citations.map((f) => f.sourceId),
    evidence: citations.map(({ field, verbatim }) => ({ field, verbatim })),
  }))
  const required = choices.filter((t) => t.required)
  if (!required.length) throw new AgentError("unreadable")
  const checks: BriefReport["followUps"] = []
  if (conflict)
    checks.push({
      action: "reconcile_property",
      citations: facts.filter(
        (f) =>
          f.field === "application_tiv_usd" || f.field === "schedule_tiv_usd"
      ),
      details: [],
    })
  if (candidates.length)
    checks.push({
      action: "verify_candidates",
      citations: candidates,
      details: [],
    })
  if (gaps.length)
    checks.push({ action: "review_gaps", citations: [], details: gaps })
  const message = JSON.stringify({
    topics: choices,
    propertyUSD,
    propertyConflict: conflict,
    candidateSources: candidates.map((f) => f.sourceId),
    hasGaps: gaps.length > 0,
  })
  function validate(raw: unknown): BriefReport {
    const parsed = briefSchema.safeParse(raw)
    check(parsed.success)
    const plan = parsed.data
    check(plan.propertyComparison === comparison)
    const selected = plan.sections.map((s) => s.topic)
    check(
      new Set(selected).size === selected.length &&
        required.every((s) => selected.includes(s.topic))
    )
    if (conflict && application && schedule) check(selected[0] === "property")
    check(
      sameIds(
        plan.followUps,
        checks.map((c) => c.action)
      )
    )
    // Check every returned source, including any lower-priority optional topic.
    const ordered = plan.sections.map(({ topic, sourceIds }) => {
      const section = sections.find((s) => s.topic === topic)
      check(
        section &&
          sameIds(
            sourceIds,
            section.citations.map((f) => f.sourceId)
          )
      )
      return section
    })
    const isRequired = (s: BriefReport["sections"][number]) =>
      required.some((r) => r.topic === s.topic)
    const context = ordered.find((s) => !isRequired(s))
    return {
      documentRunId: run.runId,
      finding: review.finding,
      guideVersion: review.guideVersion,
      ruleIds: review.ruleIds,
      sections: ordered.filter((s) => isRequired(s) || s === context),
      followUps: plan.followUps.map((action) =>
        checks.find((c) => c.action === action)!
      ),
    }
  }
  // A minimal supported plan for computing the broker prompt. The actual
  // brief is always validated separately before any results are retained.
  const requiredPlan = {
    sections: required
      .map(({ topic, sourceIds }) => ({ topic, sourceIds }))
      .sort((a, b) =>
        conflict
          ? Number(b.topic === "property") - Number(a.topic === "property")
          : 0
      ),
    propertyComparison: comparison,
    followUps: checks.map((c) => c.action),
  }
  return { message, validate, comparison, requiredPlan }
}
