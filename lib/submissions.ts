import type { Imported, Packet } from "./intake/model.ts"
import { evaluate } from "../reference/appetite.ts"
import samples from "./samples.json" with { type: "json" }

export const assistant = { name: "Anika Roy", id: "demo-assistant" }
export type Verification = { reason: string; verifiedAt: string }
export type Sample = (typeof samples)[number]

export function prepare(sample: Sample, verification?: Verification) {
  const property = sample.applicationUSD !== null
  const scheduleUSD = sample.sites.length
    ? sample.sites.reduce((sum, site) => sum + site.building + site.contents, 0)
    : null
  const verified =
    verification?.reason.trim() && sample.reply ? verification : undefined
  const reply = verified ? sample.reply : undefined
  const claimCount = sample.claimCount ?? reply?.claimCount ?? null
  const result = evaluate({
    coverage: property ? "both" : "gl",
    operation: sample.industry,
    lossReportVerified: claimCount !== null,
    applicationUSD: sample.applicationUSD,
    scheduleUSD,
    glUSD: sample.glUSD,
    openIssues: [],
    resolution:
      reply?.confirmedUSD && verified
        ? {
            actorId: assistant.id,
            evidenceId: sample.id + "/reply.txt",
            amountUSD: reply.confirmedUSD,
            reason: verified.reason,
          }
        : undefined,
  })
  const original = "/demo/submissions/" + sample.id + "/"
  const incoming = "/demo/replies/" + sample.id + "/"
  const files = [
    { title: "Broker email", url: original + "email.txt" },
    { title: "Insurance application", url: original + "application.pdf" },
    ...(scheduleUSD !== null
      ? [{ title: "Schedule of values", url: original + "schedule.xlsx" }]
      : []),
    ...(sample.claimCount !== null
      ? [{ title: "Loss history", url: original + "loss-runs.pdf" }]
      : []),
  ]
  const replyFiles = sample.reply
    ? [
        { title: "Broker reply", url: incoming + "reply.txt" },
        ...(sample.reply.claimCount !== undefined
          ? [{ title: "Updated loss history", url: incoming + "loss-runs.pdf" }]
          : []),
      ]
    : []
  return {
    ...sample,
    claimCount,
    scheduleUSD,
    result,
    ...routing(result),
    effectiveDate: "February 1, 2027",
    sender: "Jordan Lee",
    scheduleSource: "Locations!F10",
    imported: undefined,
    verified,
    files,
    replyFiles,
    coverage: property ? "Property + GL" : "General liability",
  }
}
function routing(result: ReturnType<typeof evaluate>) {
  const held = result.finding === "HOLD"
  const action = result.issues.includes("VALUE_CONFLICT")
    ? "Reconcile property values"
    : result.issues.includes("MISSING_LOSS_RUNS")
      ? "Request loss history"
      : held
        ? "Check missing evidence"
        : result.ruleIds.includes("E-01")
          ? "Review excluded operation"
          : result.ruleIds.includes("G-02")
            ? "Review liability limit"
            : result.ruleIds.includes("P-10")
              ? "Review property limit"
              : "Standard underwriting review"

  return { held, action }
}

const issueDescriptions: Record<string, string> = {
  MISSING_COVERAGE: "Confirm the coverage requested on the application.",
  MISSING_OPERATION: "Confirm the applicant’s primary operation.",
  MISSING_LOSS_RUNS: "Obtain a loss report, even if there were no claims.",
  MISSING_GL_LIMIT: "Confirm the liability limit per occurrence.",
  MISSING_PROPERTY_EVIDENCE:
    "Check the property amount and attach a complete schedule of values.",
  VALUE_CONFLICT: "Confirm the correct property value with the broker.",
}

export function assess(packet: Packet) {
  const result = evaluate({
    coverage: packet.coverage,
    operation: packet.industry,
    lossReportVerified: packet.claimCount !== null,
    applicationUSD: packet.applicationUSD,
    scheduleUSD: packet.scheduleUSD,
    glUSD: packet.glUSD,
    openIssues: packet.issues,
  })
  return {
    result,
    ...routing(result),
    coverage:
      packet.coverage === "both"
        ? "Property + GL"
        : packet.coverage === "gl"
          ? "General liability"
          : packet.coverage === "property"
            ? "Property"
            : "Unknown",
    messages: result.issues.map((issue) => issueDescriptions[issue] ?? issue),
  }
}

export function prepareImport(record: Imported) {
  const { packet } = record
  const checked = assess(packet)
  return {
    ...packet,
    ...checked,
    id: record.id,
    ageHours: 0,
    files: packet.attachments.map((attachment, i) => ({
      ...attachment,
      file: record.files[i],
    })),
    verified: undefined,
    reply: undefined,
    replyFiles: [],
    imported: {
      receivedAt: record.receivedAt,
      reference: packet.reference,
      messages: checked.messages,
    },
  }
}

export type CaseDocument =
  | { title: string; url: string }
  | { title: string; filename: string; source: string; file: File }
export type Submission =
  ReturnType<typeof prepare> | ReturnType<typeof prepareImport>
export { samples }

export function usd(amount: number) {
  return new Intl.NumberFormat("en-US", {
    style: "currency",
    currency: "USD",
    maximumFractionDigits: 0,
  }).format(amount)
}
