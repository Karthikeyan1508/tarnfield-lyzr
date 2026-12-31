import { test, after, mock } from "node:test"
import assert from "node:assert/strict"
import { createHash, randomBytes, randomUUID } from "node:crypto"
import { registerHooks } from "node:module"
import { db, seed, staff, demo, listInbox } from "./helpers/inbox.mjs"
import { decisionOptions } from "../lib/decisions.ts"

mock.timers.enable({ apis: ["Date"], now: Date.parse("2026-12-31T18:00:00Z") })
// The per-file fixture already bound both external drivers to disposable stores.
// Route the framework and project aliases exactly as in the application.
for (const name of [
  "DATABASE_URL",
  "AWS_ACCESS_KEY_ID",
  "AWS_SECRET_ACCESS_KEY",
  "AWS_ENDPOINT_URL_S3",
  "AWS_REGION",
])
  process.env[name] = "fixture.invalid"
const alias = registerHooks({
  resolve(name, ctx, next) {
    if (name === "next/server") return next("next/server.js", ctx)
    if (name.startsWith("@/lib/"))
      return {
        url: new URL("../" + name.slice(2) + ".ts", import.meta.url).href,
        shortCircuit: true,
      }
    return next(name, ctx)
  },
})
const { NextRequest } = await import("next/server.js")
const { POST } = await import("../app/api/workspace/route.ts")
alias.deregister()
const { correctEvidence, approveDraft } =
  await import("../lib/server/follow-up.ts")
const { recordDecision } = await import("../lib/server/decision.ts")
const [birch, cedar] = await seed()
after(() => db.close())
const people = {}
for (const role of [
  "underwriter",
  "senior",
  "cuo",
  "compliance",
  "assistant",
]) {
  const key = randomBytes(32).toString("hex"),
    id = randomUUID(),
    name = "Test " + role
  await db.query(
    "insert into tarnfield.staff(id,name,role,access_hash) values ($1,$2,$3,$4)",
    [id, name, role, createHash("sha256").update(key).digest("hex")]
  )
  people[role] = { id, name, role, key }
}
async function post(role, payload, op = "decision") {
  const body = JSON.stringify(payload)
  return POST(
    new NextRequest("http://localhost/api/workspace?op=" + op, {
      method: "POST",
      body,
      headers: {
        host: "localhost",
        origin: "http://localhost",
        "x-tarnfield": "workspace",
        "content-length": String(Buffer.byteLength(body)),
        cookie: role ? "tarnfield_access=" + people[role].key : "",
      },
    })
  )
}
const reason = "Compared original evidence with guide limits."
const choose = ({ reviewId }, action = "quote") => ({
  reviewId,
  action,
  reason,
})
const rows = async (query, params = []) => (await db.query(query, params)).rows

test("the decision API rejects unauthenticated, unauthorized and malformed requests", async () => {
  const valid = choose(cedar)
  assert.equal((await post(null, valid)).status, 401)
  for (const role of ["assistant", "compliance"])
    assert.equal((await post(role, valid)).status, 403)
  for (const extra of [
    { role: "cuo" },
    { actorId: staff.id },
    { reviewId: "bad" },
    { action: "accept" },
    { reason: "   " },
    { reason: "x".repeat(1601) },
    { reason: "x\0y" },
  ])
    assert.equal(
      (await post("underwriter", { ...valid, ...extra })).status,
      422
    )
  await assert.rejects(
    recordDecision(valid, { ...staff, role: "cuo" }),
    /access/
  )
  assert.equal((await rows("select * from tarnfield.decisions")).length, 0)
})

test("Birchway rejects all actions on hold and only senior authority can quote the corrected $10.8M amount", async () => {
  const original = (await listInbox()).find(
    (r) => r.remote.reviewId === birch.reviewId
  )
  assert.ok(decisionOptions("cuo", original.remote, original.packet).blocked)
  for (const action of ["quote", "decline", "refer"])
    assert.equal((await post("cuo", choose(birch, action))).status, 422)
  const data = new FormData()
  data.set("reviewId", birch.reviewId)
  data.set("reason", "Verified the synthetic broker confirmation.")
  data.set(
    "file",
    new File([await demo("replies/TF-1047/confirmation.txt")], "reply.txt")
  )
  const preview = await correctEvidence(data, staff, false)
  data.set("token", preview.token)
  const { remote, packet } = await correctEvidence(data, staff, true)
  assert.equal((await post("senior", choose(birch))).status, 422)
  assert.equal(decisionOptions("underwriter", remote, packet).canQuote, false)
  assert.equal(decisionOptions("senior", remote, packet).canQuote, true)
  const denied = await post("underwriter", choose(remote))
  assert.equal(denied.status, 422)
  assert.match((await denied.json()).error, /cannot quote/)
  const result = await post("senior", choose(remote))
  assert.equal(result.status, 201)
  const saved = await result.json()
  assert.equal(saved.role, "senior")
  assert.equal(saved.actor, people.senior.name)
  assert.equal(saved.action, "quote")
  assert.equal(saved.reason, reason)
  const refreshed = (await listInbox()).find(
    (r) => r.remote.reviewId === remote.reviewId
  )
  assert.equal(refreshed.remote.decision.action, "quote")
  assert.equal(refreshed.remote.history[1].finding, "HOLD")
  assert.equal(decisionOptions("cuo", refreshed.remote, packet), null)
  assert.equal((await post("cuo", choose(remote, "decline"))).status, 422)
  data.set("reviewId", remote.reviewId)
  await assert.rejects(correctEvidence(data, staff, false), /no longer/)
  await assert.rejects(
    approveDraft({ ...birch, reviewId: remote.reviewId }, staff),
    /no longer/
  )
})

test("Cedar allows the standard authority boundary, saves a human decline once and reloads its audit details", async () => {
  const { remote, packet } = (await listInbox()).find(
    (r) => r.remote.reviewId === cedar.reviewId
  )
  assert.equal(remote.result.propertyUSD, 10000000)
  assert.equal(decisionOptions("underwriter", remote, packet).canQuote, true)
  assert.equal(decisionOptions("assistant", remote, packet), null)
  assert.equal(
    decisionOptions("underwriter", remote, packet, "2028-01-01").blocked,
    true
  )
  const response = await post("underwriter", {
    ...choose(cedar, "decline"),
    reason: "  Synthetic decline rationale  ",
  })
  assert.equal(response.status, 201)
  assert.equal((await post("senior", choose(cedar, "refer"))).status, 422)
  const session = await (await post("compliance", {}, "session")).json()
  const decided = session.records.find(
    (r) => r.remote.reviewId === cedar.reviewId
  ).remote.decision
  assert.equal(decided.action, "decline")
  assert.equal(decided.role, "underwriter")
  assert.equal(decided.reason, "Synthetic decline rationale")
  const events = await rows(
    "select actor_id,detail from tarnfield.audit_events where event='decision' and review_id=$1",
    [cedar.reviewId]
  )
  assert.equal(events.length, 1)
  assert.equal(events[0].actor_id, people.underwriter.id)
  assert.equal(events[0].detail.reason, decided.reason)
  assert.equal(Date.parse(events[0].detail.decided_at), Date.parse(decided.at))
})

test("a revoked reviewer cannot record a decision with a previously loaded role", async () => {
  const example = await variation()
  const reviewer = people.senior
  await db.query("update tarnfield.staff set active=false where id=$1", [
    reviewer.id,
  ])
  try {
    assert.equal((await post("senior", choose(example))).status, 401)
    await assert.rejects(recordDecision(choose(example), reviewer), /access/)
    assert.equal(
      (
        await rows("select * from tarnfield.decisions where review_id=$1", [
          example.reviewId,
        ])
      ).length,
      0
    )
  } finally {
    await db.query("update tarnfield.staff set active=true where id=$1", [
      reviewer.id,
    ])
  }
})

test("Cedar at exactly $10M can be quoted once and becomes read-only", async () => {
  const example = await variation()
  const response = await post("underwriter", choose(example))
  assert.equal(response.status, 201)
  assert.equal((await response.json()).action, "quote")
  const result = (await listInbox()).find(
    (r) => r.remote.reviewId === example.reviewId
  )
  assert.equal(result.remote.decision.role, "underwriter")
  assert.equal(
    decisionOptions("underwriter", result.remote, result.packet),
    null
  )
})

// Separate submissions keep the original fixtures and their append-only history intact.
async function variation(tweaks = {}, result = {}) {
  const id = randomUUID(),
    reviewId = randomUUID()
  await db.query(
    "insert into tarnfield.submissions(id,applicant,created_by,fingerprint) values($1,'Cedar test variant',$2,$3)",
    [id, staff.id, id]
  )
  await db.query(
    `insert into tarnfield.reviews(id,submission_id,revision,guide_version,reviewed_on,packet,result)
  select $1,$2,1,guide_version,reviewed_on,packet||$3::jsonb,result||$4::jsonb from tarnfield.reviews where id=$5`,
    [
      reviewId,
      id,
      JSON.stringify(tweaks),
      JSON.stringify(result),
      cedar.reviewId,
    ]
  )
  return { reviewId }
}
test("Cedar variants cover competing actions at $10M, referral-only exceptions, and stale loss reports", async () => {
  const boundary = await variation()
  const competing = await Promise.all(
    ["quote", "refer"].map((a) => post("underwriter", choose(boundary, a)))
  )
  assert.deepEqual(competing.map((r) => r.status).sort(), [201, 422])
  assert.equal(
    (
      await rows(
        "select * from tarnfield.audit_events where review_id=$1 and event='decision'",
        [boundary.reviewId]
      )
    ).length,
    1
  )
  const exception = await variation(
    { glUSD: 2000001 },
    { finding: "REFERRAL_REQUIRED", requiresReferral: true, ruleIds: ["G-02"] }
  )
  for (const action of ["quote", "decline"])
    assert.equal((await post("cuo", choose(exception, action))).status, 422)
  const answer = await post("underwriter", choose(exception, "refer"))
  assert.equal(answer.status, 201)
  assert.equal((await answer.json()).action, "refer")
  const expired = await variation({ lossPeriod: { issued: "2020-01-01" } })
  assert.equal((await post("cuo", choose(expired, "refer"))).status, 422)
})
