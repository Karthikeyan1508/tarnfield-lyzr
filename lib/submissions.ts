import type { Imported, Packet } from "./intake/model.ts"
import { evaluate, demoDate } from "../reference/appetite.ts"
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
    claimCount,
    lossPeriod: sample.lossPeriod ?? reply?.lossPeriod ?? null,
    reviewDate: demoDate,
    states: sample.sites.map((site) => site.city.slice(-2)),
    construction: sample.construction ?? "",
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
    lossPeriod: sample.lossPeriod ?? reply?.lossPeriod ?? null,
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
          ? "Refer operation exception"
          : result.ruleIds.includes("G-02")
            ? "Refer liability exception"
            : result.requiresReferral
              ? "Refer property exception"
              : result.authority === "cuo"
                ? "Route to chief underwriter"
                : result.ruleIds.includes("P-10")
                  ? "Review property limit"
                  : "Standard underwriting review"

  return { held, action }
}

const issueDescriptions: Record<string, string> = {
  MISSING_CONSTRUCTION: "Confirm construction for all locations.",
  MISSING_STATE: "Confirm the state for each location.",
  SHORT_LOSS_PERIOD: "Request five full years of continuous loss history.",
  STALE_LOSS_REPORT: "Request a loss report issued within 90 days.",
  INVALID_LOSS_DATES: "Check the issue date and reporting period.",
  MISSING_COVERAGE: "Confirm the coverage requested on the application.",
  MISSING_OPERATION: "Confirm the applicant’s primary operation.",
  MISSING_LOSS_RUNS: "Obtain a loss report, even if there were no claims.",
  MISSING_GL_LIMIT: "Confirm the liability limit per occurrence.",
  MISSING_PROPERTY_EVIDENCE:
    "Check the property amount and attach a complete schedule of values.",
  VALUE_CONFLICT: "Confirm the correct property value with the broker.",
}

export function assess(
  packet: Packet,
  reviewDate = demoDate,
  snapshot?: ReturnType<typeof evaluate>
) {
  const result =
    snapshot ??
    evaluate({
      coverage: packet.coverage,
      operation: packet.industry,
      claimCount: packet.claimCount,
      reviewDate,
      lossPeriod: packet.lossPeriod,
      construction: packet.construction,
      states: packet.states,
      applicationUSD: packet.applicationUSD,
      scheduleUSD: packet.scheduleUSD,
      glUSD: packet.glUSD,
      openIssues: packet.issues,
      resolution: packet.confirmation,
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
  const checked = assess(
    packet,
    record.remote?.reviewedOn,
    record.remote?.result
  )
  return {
    ...packet,
    ...checked,
    id: record.id,
    ageHours: 0,
    files: packet.attachments.map((attachment, i) => ({
      ...attachment,
      file: record.remote ? undefined : record.files[i],
      documentId: record.remote?.docs[attachment.hash],
    })),
    verified: undefined,
    reply: undefined,
    replyFiles: [],
    imported: {
      remote: record.remote,
      receivedAt: record.receivedAt,
      reference: packet.reference,
      messages: checked.messages,
    },
  }
}

export type CaseDocument =
  | { title: string; url: string }
  | {
      title: string
      filename: string
      source: string
      file?: File
      documentId?: string
    }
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
