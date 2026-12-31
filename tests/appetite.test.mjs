import test from "node:test"
import assert from "node:assert/strict"
import { evaluate } from "../reference/appetite.ts"

const base = {
  coverage: "both",
  operation: "Book distribution",
  applicationUSD: 10_000_000,
  scheduleUSD: 10_000_000,
  glUSD: 2_000_000,
  lossReportVerified: true,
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
  ["At both limits", {}, "STANDARD_REVIEW", "S-01"],
  [
    "One dollar over property limit",
    { applicationUSD: 10_000_001, scheduleUSD: 10_000_001 },
    "SENIOR_REVIEW",
    "P-10",
  ],
  ["One dollar over GL limit", { glUSD: 2_000_001 }, "SENIOR_REVIEW", "G-02"],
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
  [
    "Missing report",
    { lossReportVerified: false },
    "HOLD",
    "C-01",
    "MISSING_LOSS_RUNS",
  ],
  [
    "Outside guide",
    { operation: "Tower crane rental with operators" },
    "OUTSIDE_GUIDE",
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
    "SENIOR_REVIEW",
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
      lossReportVerified: false,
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
