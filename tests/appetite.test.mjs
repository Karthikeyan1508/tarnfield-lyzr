import test from "node:test"
import assert from "node:assert/strict"
import { evaluate } from "../reference/appetite.ts"

const base = {
  coverage: "both",
  operation: "Book distribution",
  applicationUSD: 10_000_000,
  scheduleUSD: 10_000_000,
  glUSD: 2_000_000,
  claimCount: 0,
  lossPeriod: {
    from: "2021-09-01",
    through: "2026-08-31",
    issued: "2026-10-02",
  },
  reviewDate: "2026-12-31",
  states: ["TX"],
  construction: "Masonry",
  openIssues: [],
}
const atlas = { applicationUSD: 9_800_000, scheduleUSD: 12_000_000 }
const resolution = {
  amountUSD: 12_000_000,
  evidenceId: "reply-1",
  actorId: "assistant-1",
  reason: "Broker confirmed schedule",
}
const cases = [
  ["Exactly five years and 90 days old", {}, "STANDARD_REVIEW", "S-01"],
  [
    "One day short",
    { lossPeriod: { ...base.lossPeriod, from: "2021-09-02" } },
    "HOLD",
    "L-05",
    "SHORT_LOSS_PERIOD",
  ],
  [
    "91 days old",
    { lossPeriod: { ...base.lossPeriod, issued: "2026-10-01" } },
    "HOLD",
    "L-90",
    "STALE_LOSS_REPORT",
  ],
  [
    "Future report",
    { lossPeriod: { ...base.lossPeriod, issued: "2027-01-01" } },
    "HOLD",
    "L-90",
    "INVALID_LOSS_DATES",
  ],
  ["Missing dates", { lossPeriod: null }, "HOLD", "L-90", "INVALID_LOSS_DATES"],
  [
    "50M inclusive",
    { applicationUSD: 50_000_000, scheduleUSD: 50_000_000 },
    "SENIOR_REVIEW",
    "P-10",
  ],
  [
    "Above senior authority",
    { applicationUSD: 50_000_001, scheduleUSD: 50_000_001 },
    "CUO_REVIEW",
    "P-50",
  ],
  ["Out-of-guide state", { states: ["TX", "WA"] }, "REFERRAL_REQUIRED", "E-02"],
  [
    "Construction exception",
    { construction: "Frame" },
    "REFERRAL_REQUIRED",
    "E-03",
  ],
  ["Missing state", { states: [""] }, "HOLD", "C-01", "MISSING_STATE"],
  [
    "Exception retained during a hold",
    { claimCount: null, glUSD: 5_000_000 },
    "HOLD",
    "G-02",
  ],

  ["At both limits", {}, "STANDARD_REVIEW", "S-01"],
  [
    "One dollar over property limit",
    { applicationUSD: 10_000_001, scheduleUSD: 10_000_001 },
    "SENIOR_REVIEW",
    "P-10",
  ],
  [
    "One dollar over GL limit",
    { glUSD: 2_000_001 },
    "REFERRAL_REQUIRED",
    "G-02",
  ],
  ["Conflict requires assistant", atlas, "HOLD", "C-02", "VALUE_CONFLICT"],
  [
    "Verified broker correction",
    { ...atlas, resolution },
    "SENIOR_REVIEW",
    "P-10",
  ],
  [
    "Reject undocumented changes",
    { ...atlas, resolution: { ...resolution, reason: " " } },
    "HOLD",
    "C-02",
  ],
  ["Missing report", { claimCount: null }, "HOLD", "C-01", "MISSING_LOSS_RUNS"],
  [
    "Outside guide",
    { operation: "Tower crane rental with operators" },
    "REFERRAL_REQUIRED",
    "E-01",
  ],
  [
    "Liability only",
    {
      coverage: "gl",
      applicationUSD: null,
      scheduleUSD: null,
      glUSD: 3_000_000,
    },
    "REFERRAL_REQUIRED",
    "G-02",
  ],
  [
    "Property only",
    { coverage: "property", glUSD: null },
    "STANDARD_REVIEW",
    "S-01",
  ],
  ["Unknown value", { scheduleUSD: null }, "HOLD", "C-01"],
  ["Invalid amount", { glUSD: -2 }, "HOLD", "C-01"],
  ["Unverified source", { openIssues: ["CITATION_MISSING"] }, "HOLD", "C-01"],
  [
    "Hold overrides exclusion",
    {
      operation: "Tower crane rental with operators",
      claimCount: null,
    },
    "HOLD",
    "C-01",
  ],
]
for (const [name, patch, want, rule, issue] of cases)
  test(name, () => {
    const result = evaluate({ ...base, ...patch })
    assert.equal(result.finding, want)
    assert.ok(result.ruleIds.includes(rule))
    if (issue) assert.ok(result.issues.includes(issue))
    assert.ok(!("decision" in result))
  })
