// Fictional guide for synthetic commercial risks. Pure functions only.
// All amounts are whole US dollars. Evidence must be validated by the caller.
export const guide = {
  version: "demo-1.0",
  rules: {
    "C-01":
      "Hold incomplete evidence for an assistant. Require a loss report even if there are zero claims.",
    "C-02":
      "For property, reconcile application and schedule totals. Require a documented correction when they differ.",
    "E-01":
      "Tower crane rental with operators falls outside this sample guide.",
    "P-10": "Property over $10,000,000 warrants senior review.",
    "G-02": "GL per occurrence over $2,000,000 warrants senior review.",
    "S-01": "Complete files with no other flags warrant standard review.",
  },
  propertyLimit: 10_000_000,
  liabilityLimit: 2_000_000,
  excludedOperation: "Tower crane rental with operators",
} as const

export type Facts = {
  coverage: "property" | "gl" | "both" | null
  operation: string | null
  lossReportVerified: boolean
  applicationUSD: number | null
  scheduleUSD: number | null
  glUSD: number | null
  // Other unresolved items such as an unsupported source or unknown activity.
  openIssues: string[]
  // The server builds this from a verified human action on the current revision.
  resolution?: {
    amountUSD: number
    evidenceId: string
    actorId: string
    reason: string
  }
}
function validAmount(x: number | null): x is number {
  return typeof x === "number" && Number.isSafeInteger(x) && x > 0
}
export function evaluate(f: Facts) {
  const issues = [...f.openIssues]
  const checks = new Set<keyof typeof guide.rules>()
  const property = f.coverage === "both" || f.coverage === "property"
  const liability = f.coverage === "both" || f.coverage === "gl"
  let amount = property ? f.applicationUSD : null
  if (!property && !liability) issues.push("MISSING_COVERAGE")
  if (!f.operation?.trim()) issues.push("MISSING_OPERATION")
  if (f.lossReportVerified !== true) issues.push("MISSING_LOSS_RUNS")
  if (liability && !validAmount(f.glUSD)) issues.push("MISSING_GL_LIMIT")
  if (property) {
    if (!validAmount(amount) || !validAmount(f.scheduleUSD)) {
      issues.push("MISSING_PROPERTY_EVIDENCE")
    } else if (amount !== f.scheduleUSD) {
      checks.add("C-02")
      const r = f.resolution
      if (
        r &&
        r.evidenceId.trim() &&
        r.actorId.trim() &&
        r.reason.trim() &&
        (r.amountUSD === amount || r.amountUSD === f.scheduleUSD)
      ) {
        amount = r.amountUSD
      } else {
        issues.push("VALUE_CONFLICT")
        amount = null
      }
    }
  }
  const base = { guideVersion: guide.version, issues }
  if (issues.length) {
    if (issues.some((x) => x !== "VALUE_CONFLICT")) checks.add("C-01")
    return { ...base, finding: "HOLD", ruleIds: [...checks], propertyUSD: null }
  }
  const excluded =
    f.operation?.trim().toLowerCase() === guide.excludedOperation.toLowerCase()
  if (excluded) checks.add("E-01")
  if (property && amount !== null && amount > guide.propertyLimit)
    checks.add("P-10")
  if (liability && f.glUSD !== null && f.glUSD > guide.liabilityLimit)
    checks.add("G-02")
  const senior = checks.has("P-10") || checks.has("G-02")
  if (!excluded && !senior) checks.add("S-01")
  return {
    ...base,
    finding: excluded
      ? "OUTSIDE_GUIDE"
      : senior
        ? "SENIOR_REVIEW"
        : "STANDARD_REVIEW",
    ruleIds: [...checks],
    propertyUSD: amount,
  }
}
