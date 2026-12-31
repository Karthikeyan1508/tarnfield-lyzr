// One version for the fictional pilot. All amounts are whole USD.
export const guide = {
  version: "demo-2026-Q4",
  rules: {
    "C-01": "Hold incomplete or unsupported evidence for an assistant.",
    "C-02": "Reconcile conflicting totals with documented broker confirmation.",
    "L-05":
      "Require five continuous years of claims history, including zero-claim reports.",
    "L-90": "Require an issue date no more than 90 days before review.",
    "E-01":
      "Refer any operation outside the demo list, including tower crane rental with operators.",
    "E-02": "Refer property outside TX, OR, FL, OH or WI.",
    "E-03": "Refer construction other than masonry or noncombustible.",
    "P-10":
      "Above $10 million and through $50 million, a senior underwriter may quote.",
    "P-50": "Above $50 million, only the Chief Underwriting Officer may quote.",
    "G-02":
      "Refer GL limits above the demo threshold of $2 million per occurrence.",
    "S-01": "Complete evidence within the guide allows ordinary human review.",
  },
  propertyLimit: 10_000_000,
  seniorLimit: 50_000_000,
  liabilityLimit: 2_000_000,
  operations: [
    "Book distribution",
    "Office supply distribution",
    "Precision parts manufacturing",
    "Commercial laundry",
    "Interior design consulting",
  ],
  states: ["TX", "OR", "FL", "OH", "WI"],
  construction: ["Masonry", "Noncombustible"],
} as const

export type LossPeriod = { from: string; through: string; issued: string }
export type Facts = {
  coverage: "property" | "gl" | "both" | null
  operation: string | null
  claimCount: number | null
  lossPeriod: LossPeriod | null
  reviewDate: string
  states: string[]
  construction: string
  applicationUSD: number | null
  scheduleUSD: number | null
  glUSD: number | null
  openIssues: string[]
  resolution?: {
    amountUSD: number
    evidenceId: string
    actorId: string
    reason: string
  }
}
export const demoDate = "2026-12-31"
export function easternDay(now = new Date()) {
  return new Intl.DateTimeFormat("sv-SE", {
    timeZone: "America/New_York",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(now)
}
function date(iso: string) {
  if (!/^\d{4}-\d\d-\d\d$/.test(iso)) return null
  const value = new Date(iso + "T00:00:00Z")
  return Number.isFinite(value.getTime()) &&
    value.toISOString().slice(0, 10) === iso
    ? value
    : null
}

export function checkLoss(
  count: number | null,
  period: LossPeriod | null,
  asOf: string
) {
  if (count === null || !Number.isSafeInteger(count) || count < 0)
    return ["MISSING_LOSS_RUNS"]
  const from = date(period?.from ?? ""),
    end = date(period?.through ?? ""),
    issued = date(period?.issued ?? ""),
    day = date(asOf)
  const issues: string[] = []
  if (!from || !end || !issued || !day) return ["INVALID_LOSS_DATES"]
  if (end < from || end > issued || issued > day) return ["INVALID_LOSS_DATES"]
  // Dates are inclusive. The day after the last day must reach the fifth anniversary.
  const anniversary = new Date(from)
  anniversary.setUTCFullYear(from.getUTCFullYear() + 5)
  if (end.getTime() + 86400000 < anniversary.getTime())
    issues.push("SHORT_LOSS_PERIOD")
  if (day.getTime() - issued.getTime() > 90 * 86400000)
    issues.push("STALE_LOSS_REPORT")
  return issues
}
function valid(x: number | null): x is number {
  return x !== null && Number.isSafeInteger(x) && x > 0
}
function listed(value: string, values: readonly string[]) {
  return values.some(
    (item) => item.toLowerCase() === value.trim().toLowerCase()
  )
}
export function evaluate(f: Facts) {
  const issues = [
    ...f.openIssues,
    ...checkLoss(f.claimCount, f.lossPeriod, f.reviewDate),
  ]
  const checks = new Set<keyof typeof guide.rules>()
  const property = f.coverage === "both" || f.coverage === "property"
  const liability = f.coverage === "both" || f.coverage === "gl"
  if (!property && !liability) issues.push("MISSING_COVERAGE")
  if (!f.operation?.trim()) issues.push("MISSING_OPERATION")
  else if (!listed(f.operation, guide.operations)) checks.add("E-01")
  if (issues.includes("SHORT_LOSS_PERIOD")) checks.add("L-05")
  if (
    issues.includes("STALE_LOSS_REPORT") ||
    issues.includes("INVALID_LOSS_DATES")
  )
    checks.add("L-90")
  if (liability) {
    if (!valid(f.glUSD)) issues.push("MISSING_GL_LIMIT")
    else if (f.glUSD > guide.liabilityLimit) checks.add("G-02")
  }
  let tiv: number | null = null
  if (property) {
    if (!f.states.length || f.states.some((s) => !s.trim()))
      issues.push("MISSING_STATE")
    if (f.states.some((s) => s.trim() && !listed(s, guide.states)))
      checks.add("E-02")
    if (!f.construction.trim()) issues.push("MISSING_CONSTRUCTION")
    else if (!listed(f.construction, guide.construction)) checks.add("E-03")
    if (!valid(f.applicationUSD) || !valid(f.scheduleUSD))
      issues.push("MISSING_PROPERTY_EVIDENCE")
    else if (f.applicationUSD === f.scheduleUSD) tiv = f.applicationUSD
    else {
      checks.add("C-02")
      const r = f.resolution
      if (
        r &&
        r.evidenceId.trim() &&
        r.actorId.trim() &&
        r.reason.trim() &&
        [f.applicationUSD, f.scheduleUSD].includes(r.amountUSD)
      )
        tiv = r.amountUSD
      else issues.push("VALUE_CONFLICT")
    }
  }
  if (issues.some((x) => x !== "VALUE_CONFLICT")) checks.add("C-01")
  const requiresReferral = Array.from(checks).some(
    (id) => id.startsWith("E-") || id === "G-02"
  )
  const authority =
    (property && tiv === null) || !f.coverage
      ? null
      : tiv !== null && tiv > guide.seniorLimit
        ? "cuo"
        : tiv !== null && tiv > guide.propertyLimit
          ? "senior"
          : "underwriter"
  if (authority === "cuo") checks.add("P-50")
  if (authority === "senior") checks.add("P-10")
  const finding = issues.length
    ? "HOLD"
    : requiresReferral
      ? "REFERRAL_REQUIRED"
      : authority === "cuo"
        ? "CUO_REVIEW"
        : authority === "senior"
          ? "SENIOR_REVIEW"
          : "STANDARD_REVIEW"
  if (finding === "STANDARD_REVIEW") checks.add("S-01")
  return {
    guideVersion: guide.version,
    finding,
    issues,
    ruleIds: [...checks],
    propertyUSD: tiv,
    authority,
    requiresReferral,
  }
}
