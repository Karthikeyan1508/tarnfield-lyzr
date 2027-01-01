import { readFile } from "node:fs/promises"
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
for (const file of ["002_sessions", "003_staff_admin"]) {
  const sql = await readFile(
    new URL("../db/" + file + ".sql", import.meta.url),
    "utf8"
  )
  await db.exec(sql)
  await db.exec(sql)
}
const { startSession } = await import("../lib/server/sessions.ts")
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
  const token = role
    ? await startSession(people[role], people[role].key, "").catch((e) => {
        if (!e.message.includes("Staff access changed")) throw e
        return ""
      })
    : ""
  return POST(
    new NextRequest("http://localhost/api/workspace?op=" + op, {
      method: "POST",
      body,
      headers: {
        host: "localhost",
        origin: "http://localhost",
        "x-tarnfield": "workspace",
        "content-length": String(Buffer.byteLength(body)),
        cookie: role ? "tarnfield_access=" + token : "",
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

test("operations requires an active session and does not cache or expose staff credentials", async () => {
  assert.equal((await post(null, {}, "operations")).status, 401)
  assert.equal(
    (await post("assistant", {}, "operations&filter=nope")).status,
    422
  )
  for (const role of ["assistant", "compliance", "senior", "underwriter"]) {
    const res = await post(role, {}, "operations")
    assert.equal(res.status, 200)
    assert.match(res.headers.get("cache-control"), /no-store/)
    const data = await res.json()
    assert.equal(data.total, 2)
    assert.equal(data.conflicts, 1)
    assert.ok(!JSON.stringify(data).includes(people[role].key))
  }
})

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

function handoff(role, review, target, assignmentId = null, extra = {}) {
  return post(
    role,
    {
      reviewId: review.reviewId,
      ownerId: target ? people[target].id : null,
      assignmentId,
      reason,
      ...extra,
    },
    "case-assign"
  )
}
async function queue(role, filter = "mine") {
  return (
    await post(
      role,
      {},
      "operations&filter=" + filter + "&staffId=" + people.underwriter.id
    )
  ).json()
}

test("Birchway ownership requires an authorized staff member, valid reason and current handoff", async () => {
  const { staff: session } = await (
    await post("assistant", {}, "session")
  ).json()
  assert.deepEqual(session.owners.map((p) => p.role).sort(), [
    "cuo",
    "senior",
    "underwriter",
  ])
  assert.deepEqual(Object.keys(session.owners[0]).sort(), [
    "id",
    "name",
    "role",
  ])
  assert.equal((await handoff(null, birch, "senior")).status, 401)
  assert.equal((await handoff("compliance", birch, "senior")).status, 403)
  for (const extra of [
    { reason: " " },
    { reason: "x".repeat(1601) },
    { actorId: staff.id },
    { ownerId: people.assistant.id },
    { ownerId: randomUUID() },
    { ownerId: null },
  ])
    assert.equal(
      (await handoff("assistant", birch, "senior", null, extra)).status,
      422
    )
  assert.equal((await handoff("underwriter", birch, "senior")).status, 422)
  const race = await Promise.all(
    ["assistant", "underwriter"].map((role) =>
      handoff(role, birch, "underwriter")
    )
  )
  assert.deepEqual(race.map((r) => r.status).sort(), [201, 422])
  const record = await saved(race.find((r) => r.status === 201))
  const [first] = record.remote.assignments
  assert.equal(first.ownerId, people.underwriter.id)
  assert.equal(first.available, true)
  assert.equal(
    (await queue("underwriter")).cases[0].name,
    "Birchway Office Supply"
  )
  assert.equal((await queue("assistant")).matches, 0)
  assert.equal(
    (await queue("underwriter", "alerts")).cases.find(
      (row) => row.id === record.id
    ).personal,
    true
  )
  const moved = await saved(
    await handoff("underwriter", birch, "senior", first.id)
  )
  assert.equal(moved.remote.assignments.length, 2)
  const latest = moved.remote.assignments.at(-1)
  assert.equal(latest.actor, people.underwriter.name)
  assert.equal(latest.reason, reason)
  assert.equal((await handoff("assistant", birch, null, first.id)).status, 422)
  assert.equal(
    (await handoff("underwriter", birch, "underwriter", latest.id)).status,
    422
  )
  assert.equal(
    (await handoff("assistant", birch, "senior", latest.id)).status,
    422
  )
  assert.equal((await queue("underwriter")).matches, 0)
  assert.equal(
    (await queue("senior")).reviewers.find((r) => r.name === people.senior.name)
      .owned,
    1
  )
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
  assert.equal(remote.assignments.at(-1).ownerId, people.senior.id)
  assert.equal(remote.assignments.at(-1).revision, 1)
  assert.equal(
    (await handoff("assistant", birch, null, remote.assignments.at(-1).id))
      .status,
    422
  )
  assert.equal((await post("senior", choose(birch))).status, 422)
  assert.equal(decisionOptions("underwriter", remote, packet).canQuote, false)
  assert.equal(decisionOptions("senior", remote, packet).canQuote, true)
  const denied = await post("underwriter", choose(remote))
  assert.equal(denied.status, 422)
  assert.match((await denied.json()).error, /cannot quote/)
  const result = await post("senior", choose(remote))
  assert.equal(result.status, 201)
  const saved = await result.json()
  assert.equal((await queue("senior")).matches, 0)
  assert.equal(
    (await handoff("assistant", remote, null, remote.assignments.at(-1).id))
      .status,
    422
  )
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
async function variation(tweaks = {}, result = {}, source = cedar.reviewId) {
  const id = randomUUID(),
    reviewId = randomUUID()
  await db.query(
    "insert into tarnfield.submissions(id,applicant,created_by,fingerprint) values($1,'Cedar test variant',$2,$3)",
    [id, staff.id, id]
  )
  await db.query(
    `insert into tarnfield.reviews(id,submission_id,revision,guide_version,reviewed_on,packet,result)
  select $1,$2,1,guide_version,reviewed_on,packet||$3::jsonb,result||$4::jsonb from tarnfield.reviews where id=$5`,
    [reviewId, id, JSON.stringify(tweaks), JSON.stringify(result), source]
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

const referral = (role, review, assignmentId, change) =>
  post(
    role,
    { reviewId: review.reviewId, assignmentId, reason, ...change },
    "referral"
  )
const assign = (role) => ({ assigneeId: people[role].id })
const quote = { action: "quote" },
  decline = { action: "decline" }
async function saved(response) {
  assert.equal(response.status, 201)
  return response.json()
}
test("corrected Birchway keeps the initial referral and requires the current independent assignee", async () => {
  const corrected = (await listInbox()).find((row) => row.remote.revision === 2)
  const review = await variation({}, {}, corrected.remote.reviewId)
  const { operations } = await import("../lib/server/operations.ts")
  const before = await operations()
  const initial = await saved(
    await post("underwriter", choose(review, "refer"))
  )
  assert.deepEqual(initial.events, [])
  const session = await (await post("underwriter", {}, "session")).json()
  assert.deepEqual(
    session.staff.reviewers.map((r) => r.role),
    ["cuo", "senior"]
  )
  assert.deepEqual(Object.keys(session.staff.reviewers[0]).sort(), [
    "id",
    "name",
    "role",
  ])
  assert.deepEqual(
    (await (await post("assistant", {}, "session")).json()).staff.reviewers,
    []
  )
  for (const [role, status] of [
    [null, 401],
    ["assistant", 403],
    ["compliance", 403],
  ])
    assert.equal(
      (await referral(role, review, null, assign("senior"))).status,
      status
    )
  for (const invalid of [
    assign("underwriter"),
    assign("assistant"),
    quote,
    { ...assign("senior"), actorId: staff.id },
    { ...assign("cuo"), reason: "  " },
    { ...assign("senior"), ...quote },
  ])
    assert.equal(
      (await referral("underwriter", review, null, invalid)).status,
      422
    )
  assert.equal(
    (await referral("cuo", cedar, null, assign("senior"))).status,
    422
  )
  const first = await saved(
    await referral("underwriter", review, null, assign("senior"))
  )
  const id = first.events[0].id
  assert.equal(first.events[0].assigneeId, people.senior.id)
  for (const change of [assign("senior"), quote, { action: "refer" }])
    assert.equal((await referral("cuo", review, id, change)).status, 422)
  assert.equal(
    (await referral("underwriter", review, null, assign("cuo"))).status,
    422
  )
  const second = await saved(
    await referral("underwriter", review, id, assign("cuo"))
  )
  const third = await saved(
    await referral("cuo", review, second.events[1].id, assign("senior"))
  )
  assert.equal((await referral("senior", review, id, quote)).status, 422)
  const assigned = await operations("refer")
  assert.equal(assigned.refer, before.refer + 1)
  assert.equal(assigned.referred, before.referred + 1)
  assert.equal(assigned.turnaround, before.turnaround)
  assert.ok(
    assigned.reviewers.some(
      (x) => x.name === people.senior.name && x.pending > 0
    )
  )
  const latest = third.events[2].id
  const results = await Promise.all(
    [quote, decline].map((change) => referral("senior", review, latest, change))
  )
  assert.deepEqual(results.map((r) => r.status).sort(), [201, 422])
  assert.equal(
    (await referral("underwriter", review, latest, assign("cuo"))).status,
    422
  )
  const record = (await listInbox()).find(
    (row) => row.remote.reviewId === review.reviewId
  )
  assert.equal(record.remote.result.propertyUSD, 10800000)
  const final = record.remote.decision
  assert.equal(final.actorId, people.underwriter.id)
  assert.equal(final.action, "refer")
  const resolved = await operations("referred")
  assert.equal(resolved.refer, before.refer)
  assert.equal(
    resolved.quote + resolved.decline,
    before.quote + before.decline + 1
  )
  assert.equal(resolved.referred, assigned.referred)
  assert.ok(
    resolved.cases.some(
      (c) =>
        c.id === record.id &&
        c.reason === reason &&
        c.stage === final.events[3].action
    )
  )
  assert.equal(final.events.length, 4)
  assert.equal(final.events[3].event, "referral_resolved")
  assert.equal(final.events[3].actorId, people.senior.id)
  assert.equal(
    final.events[3].action,
    (await results.find((r) => r.ok).json()).events.at(-1).action
  )
})
test("Cedar rejects a referring senior, inactive reviewers and stale access, then records an independent decline", async () => {
  const review = await variation()
  await saved(await post("senior", choose(review, "refer")))
  assert.equal(
    (await referral("senior", review, null, assign("senior"))).status,
    422
  )
  const current = await saved(
    await referral("cuo", review, null, assign("cuo"))
  )
  const id = current.events[0].id
  const { saveReferral } = await import("../lib/server/referrals.ts")
  await db.query("update tarnfield.staff set active=false where id=$1", [
    people.cuo.id,
  ])
  try {
    await assert.rejects(
      saveReferral(
        { ...review, assignmentId: id, ...quote, reason },
        people.cuo
      ),
      /unavailable/
    )
    assert.equal((await referral("cuo", review, id, decline)).status, 401)
  } finally {
    await db.query("update tarnfield.staff set active=true where id=$1", [
      people.cuo.id,
    ])
  }
  const final = await saved(await referral("cuo", review, id, decline))
  assert.equal(final.events[1].action, "decline")
  assert.equal((await referral("cuo", review, id, quote)).status, 422)
})
test("Cedar guide referrals honor the senior ceiling and require chief approval above it", async () => {
  for (const propertyUSD of [10000000, 50000000, 50000001]) {
    const review = await variation(
      { glUSD: 2000001 },
      {
        propertyUSD,
        finding: "REFERRAL_REQUIRED",
        requiresReferral: true,
        authority: propertyUSD > 50000000 ? "cuo" : "senior",
      }
    )
    await saved(await post("underwriter", choose(review, "refer")))
    const assigned = await saved(
      await referral("senior", review, null, assign("senior"))
    )
    const id = assigned.events[0].id
    const response = await referral("senior", review, id, quote)
    if (propertyUSD > 50000000) {
      assert.equal(response.status, 422)
      const reassigned = await saved(
        await referral("senior", review, id, assign("cuo"))
      )
      assert.equal(
        (
          await saved(
            await referral("cuo", review, reassigned.events[1].id, quote)
          )
        ).events[2].role,
        "cuo"
      )
    } else assert.equal((await saved(response)).events[1].action, "quote")
  }
})

test("Cedar can be released, claimed and independently referred with inactive owner recovery", async () => {
  const review = await variation()
  const first = await saved(await handoff("senior", review, "senior"))
  const id = first.remote.assignments[0].id
  await db.query("update tarnfield.staff set active=false where id=$1", [
    people.senior.id,
  ])
  try {
    const alerts = await queue("assistant", "alerts")
    assert.ok(alerts.cases.some((row) => row.id === first.id && row.inactive))
    assert.ok(
      (await queue("assistant", "unassigned")).cases.some(
        (row) => row.id === first.id
      )
    )
    const released = await saved(await handoff("assistant", review, null, id))
    const release = released.remote.assignments.at(-1)
    assert.equal(release.owner, null)
    assert.equal(
      (await handoff("assistant", review, "senior", release.id)).status,
      422
    )
    assert.equal(
      (await handoff("underwriter", review, "underwriter")).status,
      422
    )
    await saved(await handoff("underwriter", review, "underwriter", release.id))
  } finally {
    await db.query("update tarnfield.staff set active=true where id=$1", [
      people.senior.id,
    ])
  }
  const mine = async (role) =>
    (await queue(role)).cases.some((row) => row.id === first.id)
  assert.ok(await mine("underwriter"))
  await saved(await post("underwriter", choose(review, "refer")))
  assert.ok(!(await mine("underwriter")))
  const assignment = await saved(
    await referral("underwriter", review, null, assign("senior"))
  )
  assert.ok(await mine("senior"))
  await db.query("update tarnfield.staff set role='assistant' where id=$1", [
    people.senior.id,
  ])
  try {
    assert.equal((await post("senior", {}, "session")).status, 401)
    const { operations } = await import("../lib/server/operations.ts")
    assert.ok(
      !(await operations("mine", 0, people.senior.id)).cases.some(
        (row) => row.id === first.id
      )
    )
    assert.ok(
      (await queue("assistant", "alerts")).cases.some(
        (row) => row.id === first.id && row.inactive
      )
    )
  } finally {
    await db.query("update tarnfield.staff set role='senior' where id=$1", [
      people.senior.id,
    ])
  }
  await saved(
    await referral("senior", review, assignment.events[0].id, decline)
  )
  assert.ok(!(await mine("senior")))
})
test("loss report warnings use Eastern calendar dates and disappear when decided", async () => {
  const { reportNotice } = await import("../lib/ownership.ts")
  const [{ today }] = await rows(
    "select (now() at time zone 'America/New_York')::date::text as today"
  )
  for (const n of [8, 7, 1, 0, -1]) {
    const issued = new Date(Date.parse(today) - (90 - n) * 86400000)
      .toISOString()
      .slice(0, 10)
    const review = await variation({ lossPeriod: { issued } })
    const assigned = await saved(
      await handoff("assistant", review, "underwriter")
    )
    const row = (await queue("underwriter")).cases.find(
      (r) => r.id === assigned.id
    )
    assert.equal(row.remaining, n)
    assert.equal(row.expired, n < 0)
    assert.equal(Boolean(reportNotice(n)), n <= 7)
    const warnings = await queue("assistant", "expiring")
    assert.equal(
      warnings.cases.some((r) => r.id === assigned.id),
      n >= 0 && n <= 7
    )
  }
  assert.equal(reportNotice(null), null)
})

test("reports and CSV are authenticated and projection excludes private identifiers", async () => {
  for (const op of ["case-report", "submissions-csv", "decisions-csv"])
    assert.equal((await post(null, {}, op)).status, 401)
  assert.equal((await post("assistant", birch, "case-report")).status, 422)
  assert.equal(
    (await post("assistant", { reviewId: "bad" }, "case-report")).status,
    422
  )
  const records = await listInbox()
  const corrected = records.find((r) => r.remote.revision === 2)
  for (const record of [
    corrected,
    records.find((r) => r.remote.reviewId === cedar.reviewId),
    records.find((r) => r.remote.decision?.events.length),
  ]) {
    const res = await post(
      "compliance",
      { reviewId: record.remote.reviewId },
      "case-report"
    )
    assert.equal(res.status, 200)
    assert.match(res.headers.get("cache-control"), /no-store/)
    const report = await res.json(),
      body = JSON.stringify(report)
    assert.equal(report.id, record.id)
    assert.ok(
      report.sections.some((s) => s.title === "Human decisions and referrals")
    )
    for (const hidden of [
      record.remote.reviewId,
      record.packet.fingerprint,
      people.assistant.key,
      people.senior.id,
      ...Object.values(record.remote.docs ?? {}),
    ])
      assert.ok(!body.includes(hidden))
    if (record === corrected) {
      assert.match(body, /Quote recorded/)
      assert.match(body, /Case handoffs/)
      assert.match(body, /Revision 2/)
    }
    if (record.remote.reviewId === cedar.reviewId) {
      assert.match(body, /Latest saved AI brief/)
      assert.match(body, /Synthetic decline rationale/)
      assert.match(body, /0 reported claims/)
    }
    if (record.remote.decision.events.length) assert.match(body, /Resolved ·/)
  }
  const history = await post("compliance", {}, "decisions-csv")
  assert.equal(history.status, 200)
  assert.match(history.headers.get("content-type"), /text\/csv/)
  const content = await history.text()
  assert.match(content, /referral_assigned/)
  assert.match(content, /referral_resolved/)
  assert.match(content, /Synthetic decline rationale/)
  assert.ok(!content.includes(people.senior.id))
  const exported = await post("assistant", {}, "submissions-csv&filter=all")
  const all = await exported.text()
  assert.match(all, /Birchway Office Supply/)
  assert.match(all, /Cedar Books LLC/)
  assert.equal(all.trim().split("\r\n").length, records.length + 1)
  const mine = await post(
    "assistant",
    {},
    "submissions-csv&filter=mine&staffId=" + people.underwriter.id
  )
  assert.equal((await mine.text()).trim().split("\r\n").length, 1)
  assert.equal(
    (await post("assistant", {}, "submissions-csv&filter=unknown")).status,
    422
  )
  const { csv } = await import("../lib/server/reports.ts")
  assert.equal(
    csv([["=1+1", "  @x", 'a"b,c', "\n-123"]]),
    '\uFEFF"\'=1+1","\'  @x","a""b,c","\'\n-123"\r\n'
  )
  assert.throws(() => csv(Array(5002).fill([])), /5,000/)
})

test("server sessions retain staff keys, expire, rotate and revoke without changing case roles", async () => {
  await db.exec("delete from tarnfield.staff_sessions")
  const { key, id } = people.senior
  async function send(op, cookie = "", body = "") {
    return POST(
      new NextRequest("http://localhost/api/workspace?op=" + op, {
        method: "POST",
        body,
        headers: {
          host: "localhost",
          origin: "http://localhost",
          "x-tarnfield": "workspace",
          "content-length": String(body.length),
          cookie,
        },
      })
    )
  }
  async function login(previous = "") {
    const response = await send("login", previous, key)
    assert.equal(response.status, 200)
    const header = response.headers.get("set-cookie")
    assert.match(header, /HttpOnly/i)
    assert.match(header, /SameSite=strict/i)
    assert.ok(!header.includes(key))
    assert.equal((await response.json()).staff.role, "senior")
    return header.split(";")[0]
  }
  const raw = "tarnfield_access=" + key
  assert.equal((await send("session", raw)).status, 401)
  const one = await login()
  const other = await login()
  assert.notEqual(one, other)
  assert.equal((await send("operations", one)).status, 200)
  assert.equal((await send("login", "", one.split("=")[1])).status, 401)
  const stored = await rows("select token_hash from tarnfield.staff_sessions")
  assert.equal(stored.length, 2)
  assert.ok(
    stored.every(
      (r) => !one.includes(r.token_hash) && !other.includes(r.token_hash)
    )
  )
  const rotated = await login(one)
  assert.equal((await send("session", one)).status, 401)
  assert.equal((await send("logout", rotated)).status, 200)
  assert.equal((await send("operations", rotated)).status, 401)
  assert.equal((await send("operations", other)).status, 200)
  await db.exec(
    "update tarnfield.staff_sessions set issued_at=now()-interval '9 hours',expires_at=now()-interval '1 hour'"
  )
  assert.equal((await send("session", other)).status, 401)
  const fresh = await login()
  await db.query("update tarnfield.staff set active=false where id=$1", [id])
  await db.query("update tarnfield.staff set active=true where id=$1", [id])
  assert.equal((await send("session", fresh)).status, 401)
  const next = await login()
  await db.query("update tarnfield.staff set role='underwriter' where id=$1", [
    id,
  ])
  await db.query("update tarnfield.staff set role='senior' where id=$1", [id])
  assert.equal((await send("session", next)).status, 401)
  assert.equal((await send("session", await login())).status, 200)
})

test("staff administration is explicit, audited, and separate from underwriting", async () => {
  const { id } = people.compliance
  const op = "staff-change"
  const data = {
    action: "create",
    role: "compliance",
    name: "Read only reviewer",
    reason: "Pilot audit",
  }
  for (const role of [null, ...Object.keys(people)]) {
    assert.equal((await post(role, {}, "staff-list")).status, role ? 403 : 401)
    assert.equal((await post(role, data, op)).status, role ? 403 : 401)
  }
  await db.query("insert into tarnfield.administrators(staff_id) values ($1)", [
    id,
  ])
  const change = (body) => post("compliance", body, op)
  const directory = async () =>
    (await post("compliance", {}, "staff-list")).json()
  const member = async () =>
    (await directory()).members.find((m) => m.name === data.name)
  for (const extra of [
    { role: "admin" },
    { reason: " " },
    { administrator: true },
    { name: "" },
    { key: people.senior.key },
  ])
    assert.equal((await change({ ...data, ...extra })).status, 422)
  assert.equal(
    (await change({ action: "deactivate", id, version: "0", reason })).status,
    422
  )
  assert.equal((await post("compliance", choose(cedar))).status, 403)
  const created = await change(data)
  assert.equal(created.status, 200)
  const { key } = await created.json()
  assert.match(key, /^[a-f0-9]{64}$/)
  assert.equal((await change(data)).status, 422)
  const request = (op, cookie = "", body = "") =>
    POST(
      new NextRequest("http://localhost/api/workspace?op=" + op, {
        method: "POST",
        body,
        headers: {
          host: "localhost",
          origin: "http://localhost",
          "x-tarnfield": "workspace",
          "content-length": String(body.length),
          cookie,
        },
      })
    )
  const signIn = async () => {
    const res = await request("login", "", key)
    assert.equal(res.status, 200)
    const { staff, records } = await res.json()
    assert.equal(staff.administrator, false)
    assert.ok(records.some((r) => r.id === "IN-1"))
    assert.ok(records.some((r) => r.id === "IN-2"))
    return res.headers.get("set-cookie").split(";")[0]
  }
  const one = await signIn(),
    two = await signIn()
  for (const op of [
    "staff-list",
    "staff-change",
    "case-assign",
    "decision",
    "referral",
    "broker-approve",
    "import",
    "correction-save",
    "superflow-run",
  ])
    assert.equal((await request(op, one)).status, 403)
  assert.equal((await (await request("account", one)).json()).others, 1)
  assert.equal((await (await request("end-others", one)).json()).others, 0)
  assert.equal((await request("operations", two)).status, 401)
  const target = await member()
  const mutation = async (action, extra = {}) =>
    change({
      action,
      id: target.id,
      version: (await member()).version,
      reason,
      ...extra,
    })
  assert.equal(target.sessions, 1)
  assert.equal((await mutation("revoke")).status, 200)
  assert.equal((await request("operations", one)).status, 401)
  assert.equal(
    (
      await change({
        action: "deactivate",
        id: target.id,
        version: target.version,
        reason,
      })
    ).status,
    422
  )
  const three = await signIn()
  assert.equal((await mutation("deactivate")).status, 200)
  assert.equal((await request("login", "", key)).status, 401)
  assert.equal((await mutation("activate")).status, 200)
  assert.equal((await request("session", three)).status, 401)
  const four = await signIn()
  const payload = {
    id: target.id,
    version: (await member()).version,
    action: "role",
    reason,
  }
  assert.deepEqual(
    (
      await Promise.all(
        ["assistant", "underwriter"].map((role) => change({ ...payload, role }))
      )
    )
      .map((r) => r.status)
      .sort(),
    [200, 422]
  )
  assert.equal((await request("operations", four)).status, 401)
  const snapshot = await directory()
  assert.equal(snapshot.history.length, 5)
  assert.ok(!JSON.stringify(snapshot).includes(key))
  assert.doesNotMatch(JSON.stringify(snapshot), /access_hash|token_hash/)
  await assert.rejects(
    db.exec("delete from tarnfield.staff_history"),
    /Append a new record/
  )
})

test("rate-limited login returns retry guidance while session reads remain independent", async () => {
  const { retryAfter } = await import("../lib/server/security.ts")
  for (let i = 0; i < 60; i++) retryAfter("login")
  const limited = await post(null, {}, "login")
  assert.equal(limited.status, 429)
  assert.ok(Number(limited.headers.get("Retry-After")) > 0)
  assert.match(limited.headers.get("Cache-Control"), /no-store/)
  assert.equal((await post(null, {}, "session")).status, 401)
})
