import { test } from "node:test"
import assert from "node:assert/strict"
import { readFile } from "node:fs/promises"
import { randomUUID } from "node:crypto"
import { z } from "zod"
import { brokerSchema } from "../lib/agents/broker.ts"
import { prepareBroker, brokerConfig } from "../lib/server/broker-agent.ts"
import { startBroker } from "../lib/server/broker-runs.ts"
import { brokerExample } from "../scripts/broker-example.mjs"
import { prepareBrief } from "../lib/server/brief-agent.ts"
import { verifyOutput } from "../lib/server/document-agent.ts"
import { assess } from "../lib/submissions.ts"

const birch = await brokerExample(false),
  cedar = await brokerExample(true)
const prepare = ({ run, brief, packet, docs, review }) =>
  prepareBroker(run, brief, packet, docs, review)
const kit = new URL("../studio/broker-correspondence/", import.meta.url)
const none = { outcome: "no_draft", subject: "", requests: [] }
function draft(input, subject = "Property value confirmation") {
  return {
    outcome: "draft",
    subject,
    requests: JSON.parse(input.message).evidence.map((e) => ({
      topic: e.topic,
      sentence: e.alternatives[0],
      sourceIds: e.sourceIds,
    })),
  }
}
test("Studio contract and synthetic messages match the server and omit private data", async () => {
  const schema = z.toJSONSchema(brokerSchema)
  delete schema.$schema
  assert.equal(schema.additionalProperties, false)
  assert.equal(schema.properties.requests.items.additionalProperties, false)
  assert.deepEqual(JSON.parse(await readFile(new URL("schema.json", kit))), {
    schema,
    name: "tarnfield_broker_correspondence",
    strict: true,
  })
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
      /@|Birchway|Cedar|TF-|\.pdf|\.xlsx|18000|18,000|D3\.9|actor|staff|HOLD|STANDARD_REVIEW|runId|secret/i
    )
  }
})

test("Birchway draft requests confirmation of both totals with exact sources and no internal details", () => {
  const before = structuredClone(birch)
  const input = prepare(birch)
  const result = input.validate(draft(input))
  assert.equal(result.draft.subject, "Property value confirmation · TF-1047")
  assert.match(result.draft.body, /\$8,400,000.*\$10,800,000.*confirm/)
  assert.doesNotMatch(
    result.draft.body,
    /HOLD|18,000|D1\.|D4\.|approve|quote|decline|refer|@/
  )
  assert.equal(result.internalChecks, true)
  assert.deepEqual(
    result.citations.map((c) => [c.sourceId, c.location]),
    [
      ["D1.12", "Page 1"],
      ["D4.S1.F10", "Locations!F10"],
    ]
  )
  assert.deepEqual(birch, before)
  assert.throws(() => input.validate(none), /invalid_output/)
})

test("Cedar's zero claims and internal incurred check cannot produce a broker draft", () => {
  const input = prepare(cedar)
  assert.deepEqual(JSON.parse(input.message), {
    evidence: [],
    internalChecks: true,
  })
  assert.equal(input.validate(none).draft, null)
  assert.throws(() => input.validate(draft(prepare(birch))), /invalid_output/)
  assert.throws(
    () => input.validate({ ...none, subject: "Submission follow-up" }),
    /invalid_output/
  )
})

for (const [title, change] of [
  [
    "changed amount",
    (q) => (q.sentence = q.sentence.replace("$8,400,000", "$9,000,000")),
  ],
  ["wrong cell", (q) => (q.sourceIds[1] = "D4.S1.F6")],
  ["omitted citation", (q) => q.sourceIds.pop()],
  ["duplicate citation", (q) => (q.sourceIds[1] = q.sourceIds[0])],
  ["unrelated request", (q) => (q.topic = "loss_history")],
  ["unapproved prose", (q) => (q.sentence += " We will bind coverage.")],
  ["contact information", (q) => (q.to = "broker@example.com")],
  ["approval", (_, p) => (p.approved = true)],
  ["delivery", (_, p) => (p.send = true)],
  ["duplicate request", (q, p) => p.requests.push(q)],
  ["incorrect subject", (_, p) => (p.subject = "Loss history request")],
])
  test("Reject " + title + " in a broker response", () => {
    const input = prepare(birch),
      plan = draft(input)
    change(plan.requests[0], plan)
    assert.throws(() => input.validate(plan), /invalid_output/)
  })

test("Prior versions, altered readings and cross-case briefs fail closed", () => {
  for (const change of [
    (b) => (b.brief.version = "old"),
    (b) => (b.run.runId = "unlinked"),
    (b) => (b.brief = cedar.brief),
    (b) => (b.run.report.facts[0].location = "Page 20"),
    (b) => b.brief.report.followUps.shift(),
    (b) => (b.review.finding = "STANDARD_REVIEW"),
  ]) {
    const copy = structuredClone(birch)
    change(copy)
    assert.throws(() => prepare(copy), /invalid_output/)
  }
})
test("An untrusted subject reference cannot inject text", () => {
  const copy = structuredClone(birch)
  copy.packet.reference = "TF-1047\r\nBcc: someone@example.com"
  const input = prepare(copy)
  assert.equal(
    input.validate(draft(input)).draft.subject,
    "Property value confirmation"
  )
})

function withLossGap(base, missing) {
  const bundle = structuredClone(base)
  const { packet, brief, run } = bundle
  if (missing) {
    packet.claimCount = null
    packet.lossPeriod = null
    packet.attachments = packet.attachments.filter((a) => a.kind !== "loss")
    bundle.docs = bundle.docs.filter((d) => d.id !== "D3")
    const { documents, facts, concerns } = run.report
    run.report = verifyOutput(
      {
        documents: documents
          .filter((d) => d.kind !== "loss")
          .map(({ id, kind }) => ({ id, kind })),
        facts: facts
          .filter((f) => !f.sourceId.startsWith("D3."))
          .map(({ field, verbatim, sourceId }) => ({
            field,
            verbatim,
            sourceId,
          })),
        concerns: concerns.map(({ reason, sourceId }) => ({
          reason,
          sourceId,
        })),
      },
      bundle.docs,
      packet
    )
  }
  bundle.review = assess(packet, "2027-06-01").result
  const prepared = prepareBrief(run, packet, bundle.docs, bundle.review)
  const plan = {
    sections: brief.report.sections
      .filter((s) => !missing || s.topic !== "loss")
      .map((s) => ({
        topic: s.topic,
        sourceIds: s.citations.map((f) => f.sourceId),
      })),
    propertyComparison: prepared.comparison,
    followUps: [
      ...brief.report.followUps
        .map((f) => f.action)
        .filter((a) => !missing || a !== "verify_candidates"),
      "review_gaps",
    ],
  }
  brief.report = prepared.validate(plan)
  return prepare(bundle)
}
test("Missing history permits a request without a fabricated citation", () => {
  const input = withLossGap(cedar, true)
  const reply = draft(input, "Loss history request")
  assert.deepEqual(input.validate(reply).citations, [])
  reply.requests[0].sourceIds.push("D3.8")
  assert.throws(() => input.validate(reply), /invalid_output/)
})
test("A stale loss report requires the actual claims history citations", () => {
  const input = withLossGap(cedar, false)
  const result = input.validate(draft(input, "Loss history request"))
  assert.deepEqual(
    result.citations.map((f) => f.sourceId),
    ["D3.8", "D3.5", "D3.6"]
  )
})
test("A combined follow-up needs both requests, in either priority order", () => {
  const input = withLossGap(birch, true),
    reply = draft(input, "Submission follow-up")
  reply.requests.reverse()
  assert.match(input.validate(reply).draft.body, /five continuous years/)
  reply.requests.pop()
  assert.throws(() => input.validate(reply), /invalid_output/)
})
test("Only assistants can start a run. Both earlier agents are ineligible as the broker agent", async () => {
  await assert.rejects(
    startBroker(randomUUID(), { role: "underwriter" }),
    /assistants/
  )
  const saved = process.env
  try {
    process.env = {
      LYZR_API_KEY: "test",
      LYZR_DOCUMENT_AGENT_ID: "first",
      LYZR_BRIEF_AGENT_ID: "second",
      LYZR_BROKER_MODEL: "gpt-6-sol",
    }
    for (const id of ["first", "second", ""]) {
      process.env.LYZR_BROKER_AGENT_ID = id
      assert.equal(brokerConfig(), null)
    }
    process.env.LYZR_BROKER_AGENT_ID = "third"
    assert.equal(brokerConfig().model, "gpt-6-sol")
    process.env.LYZR_BROKER_MODEL = "other"
    assert.equal(brokerConfig(), null)
  } finally {
    process.env = saved
  }
})
