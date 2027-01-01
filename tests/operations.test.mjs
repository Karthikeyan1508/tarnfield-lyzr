import { test, after } from "node:test"
import assert from "node:assert/strict"
import { db, seed } from "./helpers/inbox.mjs"
const { operations } = await import("../lib/server/operations.ts")

const [birch, cedar] = await seed(0)
after(() => db.close())

test("one result per applicant submission, no conflicting value and no invented decisions", async () => {
  const summary = await operations()
  assert.equal(summary.total, 2)
  assert.equal(summary.conflicts, 1)
  assert.equal(summary.held + summary.ready, 2)
  assert.equal(summary.turnaround, null)
  assert.equal(summary.days.length, 30)
  assert.equal(summary.days.at(-1).received, 2)
  assert.ok(summary.days.every((x) => x.seconds === null))
  assert.deepEqual(summary.property, [
    { region: "OR", amount: 10000000, cases: 1 },
  ])
  assert.deepEqual(summary.flows, {
    completed: 0,
    failed: 0,
    active: 0,
    interrupted: 0,
  })
  const blocked = await operations("conflicts")
  assert.deepEqual(
    blocked.cases.map((x) => x.reference),
    ["TF-1047"]
  )
  assert.equal(blocked.total, 2)
  assert.doesNotMatch(
    JSON.stringify(summary),
    /fingerprint|access_hash|object_key|@summit|attachments|actorId/
  )
  await assert.rejects(operations("unknown"), /valid page/)
  await assert.rejects(operations("all", -1), /valid page/)
  await assert.rejects(operations("all", 1.1), /valid page/)
})

test("new evidence supersedes holds, checks the 90-day cutoff and never doubles multi-state values", async () => {
  await db.query(
    `insert into tarnfield.reviews(submission_id,revision,guide_version,reviewed_on,packet,result)
 select submission_id,2,guide_version,reviewed_on,
 jsonb_set(jsonb_set(packet,'{lossPeriod,issued}',to_jsonb(((now() at time zone 'America/New_York')::date-(case when id=$1 then 90 else 91 end))::text)),
 '{states}','["WI","OR","WI"]'::jsonb),
 result || '{"finding":"SENIOR_REVIEW","propertyUSD":10800000,"issues":[]}'::jsonb
 from tarnfield.reviews where id in ($1,$2)`,
    [birch.reviewId, cedar.reviewId]
  )
  const summary = await operations("expired")
  assert.equal(summary.total, 2)
  assert.equal(summary.held, 1)
  assert.equal(summary.ready, 1)
  assert.equal(summary.conflicts, 0)
  assert.equal(summary.expired, 1)
  assert.deepEqual(
    summary.cases.map((r) => [r.reference, r.revision, r.stage]),
    [["TF-1043", 2, "held"]]
  )
  assert.deepEqual(summary.property, [
    { region: "Multiple states", amount: 21600000, cases: 2 },
  ])
})

test("all-time totals exceed inbox and monitor windows while each page stays bounded", async () => {
  await db.exec(`with inserted as (
 insert into tarnfield.submissions(id,applicant,created_by,fingerprint)
 select gen_random_uuid(),'Test copy '||n, (select id from tarnfield.staff limit 1),
 lpad(n::text,64,'0') from generate_series(1,204) n returning id)
 insert into tarnfield.reviews(submission_id,revision,guide_version,reviewed_on,packet,result)
 select inserted.id,1,guide_version,reviewed_on,packet,result from inserted cross join
 (select * from tarnfield.reviews where revision=1 and result->>'finding'='HOLD' limit 1) original;
 insert into tarnfield.audit_events(review_id,actor_id,event,detail)
 select id, (select id from tarnfield.staff limit 1),'superflow_rejected','{}' from tarnfield.reviews where revision=1;`)
  const first = await operations("conflicts")
  const last = await operations("conflicts", 25)
  assert.equal(first.total, 206)
  assert.equal(first.flows.failed, 206)
  assert.equal(first.cases.length, 8)
  assert.equal(last.cases.length, 4)
  assert.equal(first.matches, 204)
  assert.ok(!last.cases.some((r) => first.cases.some((x) => r.id === x.id)))
})

test("a property dispute does not hide a newly expired loss report", async () => {
  await db.query(
    `insert into tarnfield.reviews(submission_id,revision,guide_version,reviewed_on,packet,result)
 select submission_id,3,guide_version,reviewed_on,
 jsonb_set(packet,'{lossPeriod,issued}',to_jsonb(((now() at time zone 'America/New_York')::date-91)::text)),result
 from tarnfield.reviews where id=$1`,
    [birch.reviewId]
  )
  const report = await operations("expired")
  assert.ok(
    report.cases.some(
      (r) =>
        r.reference === "TF-1047" &&
        r.stage === "held" &&
        r.expired &&
        r.conflict
    )
  )
  assert.equal(
    report.total,
    report.held + report.ready + report.refer + report.quote + report.decline
  )
})
