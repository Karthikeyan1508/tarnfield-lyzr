import { test } from "node:test"
import assert from "node:assert/strict"
import { readFile } from "node:fs/promises"
import { randomUUID } from "node:crypto"
import { z } from "zod"
import { briefSchema, briefVersion } from "../lib/agents/brief.ts"
import { briefExample } from "../scripts/brief-example.mjs"
import { prepareBrief, briefConfig } from "../lib/server/brief-agent.ts"
import { startBrief } from "../lib/server/brief-runs.ts"
import { version } from "../lib/agents/document.ts"
import { verifyOutput } from "../lib/server/document-agent.ts"
import { assess } from "../lib/submissions.ts"

const kit = new URL("../studio/underwriting-brief/", import.meta.url)
const birch = await briefExample(false),
  cedar = await briefExample(true)
const prepare = ({ run, packet, docs, review }) =>
  prepareBrief(run, packet, docs, review)
const plan = {
  sections: [
    { topic: "property", sourceIds: ["D1.12", "D4.S1.F10"] },
    { topic: "request", sourceIds: ["D1.5", "D1.6", "D1.8", "D1.9"] },
    { topic: "liability", sourceIds: ["D1.10"] },
    { topic: "loss", sourceIds: ["D3.8", "D3.5", "D3.6"] },
  ],
  propertyComparison: "different",
  followUps: ["reconcile_property", "verify_candidates"],
}
const equal = {
  ...plan,
  propertyComparison: "equal",
  followUps: ["verify_candidates"],
}

test("Studio schema and synthetic examples match the live brief contract", async () => {
  const schema = z.toJSONSchema(briefSchema)
  delete schema.$schema
  assert.deepEqual(JSON.parse(await readFile(new URL("schema.json", kit))), {
    name: "tarnfield_underwriting_brief",
    strict: true,
    schema,
  })
  assert.equal(schema.additionalProperties, false)
  assert.equal(schema.properties.sections.items.additionalProperties, false)
  assert.notEqual(version, briefVersion)
  for (const [name, bundle] of [
    ["birchway", birch],
    ["cedar", cedar],
  ]) {
    const { message } = prepare(bundle)
    assert.equal(
      (await readFile(new URL(name + ".json", kit), "utf8")).trim(),
      message
    )
    assert.doesNotMatch(
      message,
      /@|\.xlsx|\.pdf|\.txt|fingerprint|HOLD|STANDARD_REVIEW|runId|actor|staff|secret|agent_id|total_incurred_usd/i
    )
  }
})
test("Birchway leads with both conflicting totals and preserves the saved hold", () => {
  const before = structuredClone(birch)
  const report = prepare(birch).validate(plan)
  assert.deepEqual(birch, before)
  assert.equal(report.finding, "HOLD")
  assert.match(report.sections[0].sentence, /\$8,400,000.*\$10,800,000/)
  assert.deepEqual(
    report.followUps[0].citations.map((c) => c.location),
    ["Page 1", "Locations!F10"]
  )
  assert.equal(report.followUps[1].citations[0].verbatim, "$18,000")
  assert.ok(report.sections.every((s) => s.citations.every((c) => c.match)))
})
test("Validate both optional topics before retaining the first one", () => {
  const data = structuredClone(plan)
  data.sections.push(
    { topic: "construction", sourceIds: ["D1.13"] },
    { topic: "revenue", sourceIds: ["D1.7"] }
  )
  const { validate } = prepare(birch)
  assert.deepEqual(
    validate(data).sections.map((s) => s.topic),
    ["property", "request", "liability", "loss", "construction"]
  )
  data.sections.at(-1).sourceIds = ["D1.5"]
  assert.throws(() => validate(data), /invalid_output/)
})
test("Cedar keeps zero distinct from missing history and no property conflict", () => {
  const report = prepare(cedar).validate(equal)
  assert.equal(report.finding, "STANDARD_REVIEW")
  assert.match(report.sections[0].sentence, /both show \$10,000,000/)
  assert.match(report.sections[3].sentence, /0 claims/)
  assert.deepEqual(
    report.followUps.map((f) => f.action),
    ["verify_candidates"]
  )
  assert.equal(report.followUps[0].citations[0].verbatim, "$0")
  assert.throws(() => prepare(cedar).validate(plan), /invalid_output/)
})
test("An omitted claims reading requires a gap check and cannot become zero", () => {
  const copy = structuredClone(cedar)
  const { documents, facts, concerns } = copy.run.report
  copy.run.report = verifyOutput(
    {
      documents: documents.map(({ id, kind }) => ({ id, kind })),
      facts: facts
        .filter((f) => f.field !== "claims_count")
        .map(({ field, sourceId, verbatim }) => ({
          field,
          sourceId,
          verbatim,
        })),
      concerns,
    },
    copy.docs,
    copy.packet
  )
  const input = prepare(copy)
  assert.throws(() => input.validate(equal), /invalid_output/)
  const report = input.validate({
    ...equal,
    sections: equal.sections.slice(0, 3),
    followUps: ["verify_candidates", "review_gaps"],
  })
  assert.match(report.followUps[1].details.join(" "), /Reported claims/)
  assert.ok(!report.sections.some((s) => s.topic === "loss"))
})
for (const [title, alter] of [
  ["a made-up source", (p) => (p.sections[0].sourceIds[1] = "D4.S1.F99")],
  ["the schedule header", (p) => (p.sections[0].sourceIds[1] = "D4.S1.F6")],
  [
    "a real citation from another topic",
    (p) => (p.sections[2].sourceIds = ["D1.7"]),
  ],
  ["an omitted conflicting amount", (p) => p.sections[0].sourceIds.pop()],
  ["an omitted required topic", (p) => p.sections.pop()],
  ["duplicated topics", (p) => p.sections.push(p.sections[0])],
  ["duplicate sources", (p) => p.sections[0].sourceIds.fill("D1.12")],
  [
    "an unsupported incurred total",
    (p) => p.sections[3].sourceIds.push("D3.9"),
  ],
  ["unverified prose", (p) => (p.sections[1].sentence = "Approved")],
  ["a decision", (p) => (p.decision = "quote")],
  ["a false equality", (p) => (p.propertyComparison = "equal")],
  ["missing reconciliation", (p) => p.followUps.shift()],
  ["missing manual check", (p) => p.followUps.pop()],
  ["an invented gap", (p) => p.followUps.push("review_gaps")],
  ["a buried conflict", (p) => p.sections.reverse()],
])
  test("Brief rejects " + title, () => {
    const data = structuredClone(plan)
    alter(data)
    assert.throws(() => prepare(birch).validate(data), /invalid_output/)
  })
test("A stale read, changed locator, forged match or cross-case run cannot ground a brief", () => {
  for (const mutate of [
    (x) => (x.run.version = "old"),
    (x) => (x.run.report.facts[0].location = "Page 8"),
    (x) => (x.run.report.facts.find((f) => !f.match).match = true),
    (x) => (x.run = cedar.run),
  ]) {
    const copy = structuredClone(birch)
    mutate(copy)
    assert.throws(() => prepare(copy), /invalid_output/)
  }
})
test("Unmatched schedule values are held back from the brief", () => {
  const copy = structuredClone(cedar)
  copy.packet.scheduleUSD = 9900000
  copy.review = assess(copy.packet).result
  copy.run.report.facts.find((f) => f.field === "schedule_tiv_usd").match =
    false
  copy.run.report.warnings.push(
    "The application and schedule differ. Ask the broker to confirm the property total."
  )
  const input = prepare(copy)
  assert.equal(JSON.parse(input.message).propertyUSD.schedule, null)
  assert.throws(() => input.validate(equal), /invalid_output/)
})
test("Only assistants can start briefs and Agent 1 cannot be used as Agent 2", async () => {
  await assert.rejects(
    startBrief(randomUUID(), { role: "underwriter" }),
    /assistants/
  )
  const saved = process.env
  try {
    process.env = {
      LYZR_API_KEY: "test",
      LYZR_DOCUMENT_AGENT_ID: "first",
      LYZR_BRIEF_AGENT_ID: "first",
    }
    assert.equal(briefConfig(), null)
    delete process.env.LYZR_BRIEF_AGENT_ID
    assert.equal(briefConfig(), null)
  } finally {
    process.env = saved
  }
})
