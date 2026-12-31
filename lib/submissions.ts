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
    held,
    action,
    verified,
    files,
    replyFiles,
    coverage: property ? "Property + GL" : "General liability",
  }
}
export type Submission = ReturnType<typeof prepare>
export { samples }

export function usd(amount: number) {
  return new Intl.NumberFormat("en-US", {
    style: "currency",
    currency: "USD",
    maximumFractionDigits: 0,
  }).format(amount)
}
