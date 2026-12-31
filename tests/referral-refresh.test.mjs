import { test, after, mock } from "node:test"
import assert from "node:assert/strict"
import { randomUUID, randomBytes } from "node:crypto"
import {
  db,
  seed,
  staff,
  objects,
  demo,
  download,
  listInbox,
} from "./helpers/inbox.mjs"
import { lossPDF } from "./helpers/loss-pdf.mjs"
import { decisionOptions, expiredReferral, outcome } from "../lib/decisions.ts"
import { easternDay } from "../reference/appetite.ts"

mock.timers.enable({ apis: ["Date"], now: Date.parse("2026-12-31T18:00:00Z") })
const { correctEvidence, approveDraft } =
  await import("../lib/server/follow-up.ts")
const { recordDecision } = await import("../lib/server/decision.ts")
const { saveReferral } = await import("../lib/server/referrals.ts")
const { loadBrokerState } = await import("../lib/server/broker-runs.ts")
const { flowStatus } = await import("../lib/server/superflow-runs.ts")
const [birch, cedar] = await seed()
after(() => db.close())

async function reviewer(role) {
  const user = { id: randomUUID(), name: "Synthetic " + role, role }
  await db.query(
    "insert into tarnfield.staff(id,name,role,access_hash) values($1,$2,$3,$4)",
    [user.id, user.name, user.role, randomBytes(32).toString("hex")]
  )
  return user
}
const uw = await reviewer("underwriter"),
  senior = await reviewer("senior")
const reason = "Checked the synthetic submission and verified the evidence."
function form(reviewId, file) {
  const data = new FormData()
  data.set("reviewId", reviewId)
  data.set("reason", reason)
  data.set("file", file)
  return data
}
const preview = (data) => correctEvidence(data, staff, false)
const save = (data) => correctEvidence(data, staff, true)
async function verify(data) {
  const check = await preview(data)
  data.set("token", check.token)
  return save(data)
}
const refer = (reviewId) =>
  recordDecision({ reviewId, reason, action: "refer" }, uw)
const assign = (reviewId) =>
  saveReferral(
    { reviewId, reason, assignmentId: null, assigneeId: senior.id },
    uw
  )
const resolve = (reviewId, assignmentId, action) =>
  saveReferral({ reviewId, assignmentId, reason, action }, senior)
const find = async (reviewId) =>
  (await listInbox()).find((item) => item.remote.reviewId === reviewId)
const expired = (row) =>
  expiredReferral(row.packet, row.remote.decision, easternDay())
const clock = (iso) => mock.timers.setTime(Date.parse(iso))

test("Birchway preserves the corrected property confirmation, assignment and review trail across expiry", async () => {
  const original = await verify(
    form(
      birch.reviewId,
      new File([await demo("replies/TF-1047/confirmation.txt")], "confirm.txt")
    )
  )
  const id = original.remote.reviewId
  await refer(id)
  const assigned = await assign(id)
  const assignment = assigned.events[0].id
  const report = lossPDF(original.packet, "10 Mar 2027", { claims: 2 })
  const data = form(id, report)
  clock("2027-03-11T04:59:59Z")
  assert.equal(easternDay(), "2027-03-10")
  assert.equal(expired(await find(id)), false)
  await assert.rejects(preview(data), /no longer/)
  clock("2027-03-11T05:00:00Z")
  const pending = await find(id)
  assert.equal(expired(pending), true)
  assert.equal(
    decisionOptions(
      "senior",
      pending.remote,
      pending.packet,
      easternDay(),
      true
    ).blocked,
    true
  )
  for (const action of ["quote", "decline"])
    await assert.rejects(resolve(id, assignment, action), /unavailable/)
  const before = objects.size
  await assert.rejects(correctEvidence(data, senior, false), /Choose/)
  await assert.rejects(
    preview(form(id, new File(["fake"], "confirmation.txt"))),
    /loss history PDF/
  )
  await assert.rejects(
    preview(
      form(
        id,
        new File(
          [await demo("intake/application.pdf"), "\n%reissued"],
          "application.pdf"
        )
      )
    ),
    /loss history PDF/
  )
  const other = await find(cedar.reviewId)
  await assert.rejects(
    preview(form(id, lossPDF(other.packet, "10 Mar 2027"))),
    /reference/
  )
  for (const file of [
    lossPDF(original.packet, "10 Dec 2026", {
      period: "01 Dec 2021 to 30 Nov 2026",
    }),
    lossPDF(original.packet, "12 Mar 2027"),
    lossPDF(original.packet, "10 Mar 2027", {
      period: "01 Mar 2023 to 28 Feb 2027",
    }),
    lossPDF(original.packet, "10 Mar 2027", {
      coverage: "General liability only",
    }),
  ])
    await assert.rejects(preview(form(id, file)), /five-year/)
  const check = await preview(data)
  assert.ok(
    check.changes.some(
      (item) =>
        item.label === "Claims" && item.before === "1" && item.after === "2"
    )
  )
  assert.equal(check.result.propertyUSD, 10800000)
  assert.equal(objects.size, before)
  await assert.rejects(save(data), /Preview/)
  data.set("token", check.token)
  const competing = await Promise.allSettled([save(data), save(data)])
  assert.equal(competing.filter((r) => r.status === "fulfilled").length, 1)
  assert.equal(objects.size, before + 1)
  const updated = competing.find((r) => r.status === "fulfilled").value
  const { remote, packet } = updated
  assert.equal(remote.revision, 3)
  assert.equal(expired(updated), false)
  assert.equal(packet.claimCount, 2)
  assert.deepEqual(packet.confirmation, original.packet.confirmation)
  assert.equal(remote.result.propertyUSD, 10800000)
  assert.deepEqual(remote.decision, assigned)
  assert.deepEqual(
    remote.history.map((h) => h.issued),
    ["2027-03-10", "2026-12-10", "2026-12-10"]
  )
  assert.equal(remote.history[0].reason, reason)
  assert.equal(remote.history[0].actor, staff.name)
  assert.equal(remote.archived.length, 1)
  assert.deepEqual(
    Buffer.from(await download(remote.archived[0].documentId)),
    await demo("intake/loss-runs.pdf")
  )
  await assert.rejects(resolve(id, assignment, "quote"), /unavailable/)
  await assert.rejects(refer(remote.reviewId), /access/)
  await assert.rejects(
    approveDraft({ ...birch, reviewId: remote.reviewId }, staff),
    /no longer/
  )
  assert.equal((await loadBrokerState(remote.reviewId, staff)).canRun, false)
  await assert.rejects(flowStatus(remote.reviewId, staff), /open review/)
  const final = await resolve(remote.reviewId, assignment, "quote")
  assert.equal(outcome(final).action, "quote")
  assert.equal(outcome(final).evidenceReviewId, remote.reviewId)
  assert.equal(final.actorId, uw.id)
  assert.equal(final.events.length, 2)
  clock("2027-08-01T18:00:00Z")
  assert.equal(expired(await find(remote.reviewId)), false)
  await assert.rejects(preview(form(remote.reviewId, report)), /no longer/)
})

test("Cedar can refresh while unassigned, refresh again after assignment, and resolve once with zero claims", async () => {
  clock("2026-12-31T18:00:00Z")
  const id = cedar.reviewId
  await refer(id)
  clock("2027-03-11T16:00:00Z")
  const original = await find(id)
  assert.equal(expired(original), true)
  const data = form(id, lossPDF(original.packet, "11 Mar 2027"))
  data.set("token", (await preview(data)).token)
  clock("2027-03-12T16:00:00Z")
  await assert.rejects(save(data), /Preview/)
  const first = await verify(data)
  assert.equal(first.packet.claimCount, 0)
  assert.equal(first.remote.decision.events.length, 0)
  const assigned = await assign(first.remote.reviewId)
  const assignment = assigned.events[0].id
  clock("2027-06-11T16:00:00Z")
  assert.equal(expired(await find(first.remote.reviewId)), true)
  const second = await verify(
    form(
      first.remote.reviewId,
      lossPDF(first.packet, "10 Jun 2027", {
        period: "01 Jun 2022 to 31 May 2027",
      })
    )
  )
  assert.equal(second.packet.claimCount, 0)
  assert.equal(second.remote.revision, 3)
  assert.equal(second.remote.archived.length, 2)
  assert.equal(second.remote.result.propertyUSD, 10000000)
  assert.deepEqual(second.remote.decision, assigned)
  assert.equal(expired(second), false)
  const final = await resolve(second.remote.reviewId, assignment, "decline")
  assert.equal(outcome(final).action, "decline")
  await assert.rejects(
    resolve(second.remote.reviewId, assignment, "quote"),
    /unavailable/
  )
  assert.equal(
    (
      await db.query(
        "select count(*)::int n from tarnfield.decisions where review_id=$1 and action='refer'",
        [id]
      )
    ).rows[0].n,
    1
  )
  assert.deepEqual((await find(second.remote.reviewId)).remote.decision, final)
})
