import { test, after, mock } from "node:test"
import assert from "node:assert/strict"
import { randomUUID } from "node:crypto"
import {
  seed,
  db,
  staff,
  objects,
  demo,
  download,
  listInbox,
} from "./helpers/inbox.mjs"

mock.timers.enable({ apis: ["Date"], now: Date.parse("2026-12-31T18:00:00Z") })
const { approveDraft, correctEvidence } =
  await import("../lib/server/follow-up.ts")
const { loadBrokerState } = await import("../lib/server/broker-runs.ts")
const [birch, cedar] = await seed()
after(() => db.close())
const reply = (await demo("replies/TF-1047/confirmation.txt")).toString()
const reason = "Checked the synthetic reply against the original schedule."
function form(record, file = reply, note = reason) {
  const data = new FormData()
  data.set("reviewId", record.reviewId)
  data.set("reason", note)
  data.set(
    "file",
    typeof file === "string" ? new File([file], "reply.txt") : file
  )
  return data
}
const preview = (data, actor = staff) => correctEvidence(data, actor, false)
const save = (data) => correctEvidence(data, staff, true)
const rows = async (query, params = []) => (await db.query(query, params)).rows

test("approval requires a current, unchanged, completed draft and an authorized staff account", async () => {
  for (const changes of [
    { runId: randomUUID() },
    { subject: birch.subject + " " },
    { body: birch.body + "\n" },
    { reviewId: cedar.reviewId, runId: cedar.runId },
    { approvedBy: staff.id },
  ]) {
    await assert.rejects(
      approveDraft({ ...birch, ...changes }, staff),
      /no longer|Check/
    )
  }
  await assert.rejects(
    approveDraft(birch, { ...staff, role: "compliance" }),
    /staff role/
  )
  await assert.rejects(
    approveDraft(birch, { ...staff, id: randomUUID() }),
    /no longer/
  )
  assert.equal(
    (await rows("select * from tarnfield.broker_messages")).length,
    0
  )
  const updated = await approveDraft(birch, staff)
  const approval = updated.remote.history[0].approval
  assert.equal(approval.text, "Subject: " + birch.subject + "\n\n" + birch.body)
  assert.equal(approval.actor, staff.name)
  assert.equal(approval.runId, birch.runId)
  assert.equal(updated.remote.result.finding, "HOLD")
  await assert.rejects(approveDraft(birch, staff), /no longer/)
  assert.deepEqual(
    await rows(
      "select actor_id,detail from tarnfield.audit_events where event='message_approved'"
    ),
    [{ actor_id: staff.id, detail: { messageId: birch.runId } }]
  )
})

test("invalid evidence, mixed submissions, blank reasons and changed previews cannot write", async () => {
  await assert.rejects(
    preview(form(birch), { ...staff, role: "underwriter" }),
    /Choose/
  )
  await assert.rejects(preview(form(birch, reply, "  ")), /why/)
  await assert.rejects(preview(form(cedar)), /no unresolved/)
  for (const [changed, error] of [
    [reply.replace("mira@", "other@"), /From/],
    [reply.replace("1047", "1043"), /Subject/],
    [reply.replace("10,800,000", "9,000,000"), /original total/],
    [reply + "\nConfirmed property value: $8,400,000", /original total/],
  ])
    await assert.rejects(preview(form(birch, changed)), error)
  const app = new File([await demo("intake/application.pdf")], "app.pdf")
  await assert.rejects(preview(form(cedar, app)), /reference/)
  await assert.rejects(preview(form(birch, app)), /already/)
  const alternative = await preview(
    form(birch, reply.replace("10,800,000", "8,400,000"))
  )
  assert.equal(alternative.result.finding, "STANDARD_REVIEW")
  const data = form(birch)
  await assert.rejects(save(data), /Preview/)
  data.set("token", alternative.token)
  await assert.rejects(save(data), /Preview/)
  data.set("token", (await preview(data)).token)
  data.set("reason", "Different reason")
  await assert.rejects(save(data), /Preview/)
  assert.equal(objects.size, 8)
  assert.equal((await rows("select * from tarnfield.reviews")).length, 2)
})

test("Birchway retains both totals, the approved text and original citations on a new senior review", async () => {
  const data = form(birch)
  const check = await preview(data)
  assert.equal(check.result.finding, "SENIOR_REVIEW")
  assert.equal(check.result.propertyUSD, 10800000)
  data.set("token", check.token)
  const { packet, remote } = await save(data)
  assert.equal(remote.revision, 2)
  assert.equal(packet.applicationUSD, 8400000)
  assert.equal(packet.scheduleUSD, 10800000)
  assert.equal(remote.history[1].approval.runId, birch.runId)
  assert.equal(remote.history[1].finding, "HOLD")
  assert.equal(remote.history[0].approval, null)
  assert.equal(remote.history[0].reason, reason)
  assert.equal(remote.archived.length, 0)
  const doc = remote.docs[packet.confirmation.evidenceId]
  assert.equal(new TextDecoder().decode(await download(doc)), reply)
  assert.deepEqual(
    await rows(
      "select document_id,value,locator from tarnfield.evidence where review_id=$1 and field='confirmation'",
      [remote.reviewId]
    ),
    [{ document_id: doc, value: 10800000, locator: "Line 4" }]
  )
  assert.equal((await loadBrokerState(remote.reviewId, staff)).last, null)
  assert.equal((await loadBrokerState(birch.reviewId, staff)).canRun, false)
  await assert.rejects(save(data), /no longer/)
  await assert.rejects(approveDraft(birch, staff), /no longer/)
})

test("Cedar replacement preserves zero claims and archived original without creating a draft or decision", async () => {
  const original = await demo("submissions/TF-1043/loss-runs.pdf")
  const revised = new File(
    [original, "\n% synthetic reissue\n"],
    "reissued.pdf"
  )
  const data = form(cedar, revised, "Verified reissued synthetic loss report")
  const check = await preview(data)
  assert.equal(check.result.finding, "STANDARD_REVIEW")
  assert.deepEqual(check.changes, [])
  data.set("token", check.token)
  const { remote, packet } = await save(data)
  assert.equal(packet.claimCount, 0)
  assert.equal(remote.archived.length, 1)
  assert.deepEqual(
    Buffer.from(await download(remote.archived[0].documentId)),
    original
  )
  assert.equal(remote.history[1].approval, null)
  assert.equal((await loadBrokerState(remote.reviewId, staff)).last, null)
  assert.deepEqual(
    (await listInbox()).map((r) => r.remote.revision),
    [2, 2]
  )
  assert.equal(objects.size, 10)
  assert.equal(
    (await rows("select * from tarnfield.broker_messages")).length,
    1
  )
  assert.equal((await rows("select * from tarnfield.decisions")).length, 0)
})

test("resolved originals stay different without asking the broker twice or leaking the reason", async () => {
  const { brokerExample } = await import("../scripts/broker-example.mjs")
  const { verifyOutput } = await import("../lib/server/document-agent.ts")
  const { prepareBrief } = await import("../lib/server/brief-agent.ts")
  const { prepareBroker } = await import("../lib/server/broker-agent.ts")
  const { packet, remote } = (await listInbox()).find(
    (record) => record.packet.reference === "TF-1047"
  )
  const { run, brief, docs } = await brokerExample(false)
  const { documents, facts, concerns } = run.report
  run.report = verifyOutput(
    {
      documents: documents.map(({ id, kind }) => ({ id, kind })),
      facts: facts.map(({ field, sourceId, verbatim }) => ({
        field,
        sourceId,
        verbatim,
      })),
      concerns: concerns.map(({ sourceId, reason }) => ({ sourceId, reason })),
    },
    docs,
    packet
  )
  assert.ok(run.report.warnings.every((w) => !w.includes("Ask the broker")))
  const input = prepareBrief(run, packet, docs, remote.result)
  const summary = JSON.parse(input.message)
  assert.equal(summary.propertyConflict, false)
  assert.equal(input.comparison, "different")
  assert.equal(input.message.includes(reason), false)
  brief.report = input.validate({
    sections: summary.topics
      .filter((s) => s.required)
      .map(({ topic, sourceIds }) => ({ topic, sourceIds })),
    propertyComparison: "different",
    followUps: ["verify_candidates"],
  })
  const broker = prepareBroker(run, brief, packet, docs, remote.result)
  assert.deepEqual(JSON.parse(broker.message).evidence, [])
  assert.equal(
    broker.validate({ outcome: "no_draft", subject: "", requests: [] }).draft,
    null
  )
})

test("a replacement application retires a prior confirmation while a reissued loss report retains it", async () => {
  const { remote } = (await listInbox()).find(
    (record) => record.packet.reference === "TF-1047"
  )
  const reissue = async (name) =>
    new File([await demo("intake/" + name), "\n% synthetic reissue\n"], name)
  const loss = await preview(form(remote, await reissue("loss-runs.pdf")))
  assert.equal(loss.result.finding, "SENIOR_REVIEW")
  const app = await preview(form(remote, await reissue("application.pdf")))
  assert.equal(app.result.finding, "HOLD")
  assert.ok(app.result.issues.includes("VALUE_CONFLICT"))
  assert.ok(
    app.changes.some(
      (c) => c.label === "Confirmed value" && c.after === "Missing"
    )
  )
})
