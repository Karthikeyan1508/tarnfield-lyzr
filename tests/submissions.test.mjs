import test from "node:test"
import assert from "node:assert/strict"
import { existsSync } from "node:fs"
import { samples, prepare } from "../lib/submissions.ts"

const confirmed = {
  reason: "Confirmed against broker reply",
  verifiedAt: "2026-12-31T08:00:00.000Z",
}
test("each sample links to its actual documents", () => {
  for (const sample of samples) {
    const file = prepare(sample)
    for (const doc of [...file.files, ...file.replyFiles]) {
      assert.ok(
        existsSync(new URL("../public" + doc.url, import.meta.url)),
        doc.url
      )
    }
  }
})
test("the inbox starts with two holds and three complete files", () => {
  const held = samples.filter((sample) => prepare(sample).held)
  assert.deepEqual(
    held.map((s) => s.id),
    ["TF-1042", "TF-1044"]
  )
  assert.equal(samples.length, 5)
})
test("Atlas keeps both original amounts after verification and now needs senior review", () => {
  const atlas = samples.find((s) => s.id === "TF-1042")
  assert.equal(prepare(atlas, { ...confirmed, reason: " " }).held, true)
  const file = prepare(atlas, confirmed)
  assert.equal(file.applicationUSD, 9800000)
  assert.equal(file.scheduleUSD, 12000000)
  assert.equal(file.result.propertyUSD, 12000000)
  assert.deepEqual(file.result.ruleIds, ["C-02", "P-10"])
  assert.equal(file.result.finding, "SENIOR_REVIEW")
  assert.equal(prepare(atlas).held, true)
})
test("missing loss history is distinct from a report of zero losses", () => {
  const harbor = samples.find((s) => s.id === "TF-1044")
  assert.equal(prepare(harbor).claimCount, null)
  const reviewed = prepare(harbor, confirmed)
  assert.equal(reviewed.claimCount, 0)
  assert.equal(reviewed.result.finding, "STANDARD_REVIEW")
})
