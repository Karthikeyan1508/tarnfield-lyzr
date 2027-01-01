import { test, after, mock } from "node:test"
import assert from "node:assert/strict"
import { readFile } from "node:fs/promises"
import { seed, db, staff, demo, listInbox } from "./helpers/inbox.mjs"
mock.timers.enable({ apis: ["Date"], now: Date.parse("2026-12-31T18:00:00Z") })
const { mailbox, unpack, receiveMail, dispatch, processMail } =
  await import("../lib/server/mail.ts")
const { approveDraft } = await import("../lib/server/follow-up.ts")
const [birch, cedar] = await seed()
const migration = await readFile(
  new URL("../db/004_mail.sql", import.meta.url),
  "utf8"
)
await db.exec(migration)
await db.exec(migration)
for (const name of ["002_sessions", "005_gmail"])
  await db.exec(
    await readFile(new URL("../db/" + name + ".sql", import.meta.url), "utf8")
  )
after(() => db.close())
const reason =
  "Verified the broker against the original and called the listed contact."
const raw = await demo("replies/TF-1047/confirmation.txt")
const eml = (body) => new File([body], "email.eml")
const readonly = { ...staff, role: "compliance" }
function multipart(ref, parts) {
  const lines = [
    "From: Jordan Lee <jordan@summit.example>",
    "Subject: " + ref,
    "MIME-Version: 1.0",
    'Content-Type: multipart/mixed; boundary="tarnfield"',
    "",
    "--tarnfield",
    "Content-Type: text/plain; charset=UTF-8",
    "",
    "Review the attached evidence.",
  ]
  for (const [name, bytes] of parts)
    lines.push(
      "--tarnfield",
      "Content-Type: application/octet-stream",
      'Content-Disposition: attachment; filename="' + name + '"',
      "Content-Transfer-Encoding: base64",
      "",
      bytes.toString("base64")
    )
  return eml([...lines, "--tarnfield--", ""].join("\r\n"))
}
test("synthetic mailbox rejects forged headers, mixed references, unsafe files and unauthorized intake", async () => {
  for (const text of [
    "From: another@example.example\n" + raw,
    raw.toString().replace("TF-1047", "TF-1047 TF-1043"),
    raw.toString().replace("summit.example", "real.com"),
  ])
    await assert.rejects(unpack(eml(text)))
  await assert.rejects(unpack(multipart("TF-1047", [["run.exe", raw]])))
  await assert.rejects(receiveMail(eml(raw), readonly))
  assert.deepEqual(await mailbox(), [])
})
test("Birchway needs approval and an exact recipient, Cedar has no outbound message", async () => {
  const send = {
    reviewId: birch.reviewId,
    approvalId: birch.runId,
    recipient: "mira@summit.example",
  }
  await assert.rejects(dispatch(send, staff))
  await approveDraft(birch, staff)
  assert.equal((await mailbox())[0].status, "approved")
  await assert.rejects(
    dispatch({ ...send, recipient: "other@summit.example" }, staff)
  )
  await assert.rejects(dispatch({ ...send, body: "override" }, staff))
  await assert.rejects(dispatch(send, readonly))
  await assert.rejects(
    dispatch(
      { ...send, reviewId: cedar.reviewId, recipient: "jordan@summit.example" },
      staff
    )
  )
  const results = await Promise.allSettled([
    dispatch(send, staff),
    dispatch(send, staff),
  ])
  assert.equal(results.filter((r) => r.status === "fulfilled").length, 1)
  const [item] = await mailbox()
  assert.equal(item.status, "simulated")
  assert.equal(item.text, "Subject: " + birch.subject + "\n\n" + birch.body)
  assert.ok(
    !(await listInbox()).find((x) => x.id === "IN-2").remote.history[0].approval
  )
})
test("Birchway reply stays pending until verified and cannot replay", async () => {
  const file = eml(raw)
  const { id } = await receiveMail(file, staff)
  await assert.rejects(receiveMail(file, staff), /already/)
  const input = { id, reason }
  const preview = await processMail(input, staff, false)
  assert.equal(preview.correction.result.finding, "SENIOR_REVIEW")
  assert.equal(
    (await listInbox()).find((x) => x.id === "IN-1").remote.result.finding,
    "HOLD"
  )
  await assert.rejects(
    processMail(
      { ...input, token: preview.token, reason: "different" },
      staff,
      true
    )
  )
  await assert.rejects(
    processMail({ ...input, token: preview.token }, readonly, true)
  )
  const saved = await processMail(
    { ...input, token: preview.token },
    staff,
    true
  )
  assert.equal(saved.remote.result.propertyUSD, 10800000)
  assert.equal(saved.remote.revision, 2)
  assert.equal(saved.remote.decision, null)
  assert.equal((await mailbox()).find((m) => m.id === id).status, "applied")
  await assert.rejects(processMail(input, staff, false), /already/)
})
test("Cedar accepts a replacement loss PDF and preserves zero claims without a decision", async () => {
  const original = await demo("submissions/TF-1043/loss-runs.pdf")
  const file = multipart("Re: TF-1043", [
    ["reissued.pdf", Buffer.concat([original, Buffer.from("\n% updated\n")])],
  ])
  const { id } = await receiveMail(file, staff)
  const preview = await processMail({ id, reason }, staff, false)
  const saved = await processMail(
    { id, reason, token: preview.token },
    staff,
    true
  )
  assert.equal(saved.packet.claimCount, 0)
  assert.equal(saved.remote.result.finding, "STANDARD_REVIEW")
  assert.equal(saved.remote.history[0].approval, null)
  assert.equal(saved.remote.decision, null)
})
test("new multipart submission extracts sources and saves a single case with history", async () => {
  const files = await Promise.all(
    ["application.pdf", "schedule.xlsx", "loss-runs.pdf"].map(async (name) => [
      name,
      await demo("submissions/TF-1042/" + name),
    ])
  )
  const { id } = await receiveMail(multipart("TF-1042", files), staff)
  const { token } = await processMail({ id, reason }, staff, false)
  assert.equal((await listInbox()).length, 2)
  const saved = await processMail({ id, reason, token }, staff, true)
  assert.equal(saved.packet.attachments.length, 4)
  assert.equal(saved.packet.reference, "TF-1042")
  assert.equal((await mailbox()).find((m) => m.id === id).reason, reason)
  assert.equal((await listInbox()).length, 3)
})
test("wrong sender, unknown reply and ambiguous matches cannot change a case", async () => {
  for (const body of [
    raw.toString().replace("mira@", "other@"),
    raw.toString().replace("TF-1047", "Re: TF-9999"),
  ]) {
    await assert.rejects(receiveMail(eml(body), staff), /match/i)
  }
  await db.exec(`insert into tarnfield.submissions(id,applicant,created_by,fingerprint,reference)
 select gen_random_uuid(),applicant,created_by,'duplicate-test',reference from tarnfield.submissions where number=1;
 insert into tarnfield.reviews(id,submission_id,revision,guide_version,reviewed_on,packet,result)
 select gen_random_uuid(),(select id from tarnfield.submissions where fingerprint='duplicate-test'),1,guide_version,reviewed_on,packet,result from tarnfield.reviews where id='${birch.reviewId}'`)
  await assert.rejects(
    receiveMail(eml(raw + "Different copy"), staff),
    /Multiple cases/
  )
})

test("opt-in folder pickup deduplicates across restarts without changing a submission", async () => {
  const { collect } = await import("../scripts/mail-pickup.mjs")
  const { mkdtemp, writeFile, unlink, rmdir } = await import("node:fs/promises")
  const { tmpdir } = await import("node:os")
  const { join } = await import("node:path")
  const folder = await mkdtemp(join(tmpdir(), "tarnfield-mail-"))
  const name = join(folder, "cedar.eml")
  const before = await listInbox()
  try {
    await writeFile(name, await demo("mail/cedar.eml"))
    await assert.rejects(collect(folder, readonly))
    const seen = new Map()
    assert.equal((await collect(folder, staff, seen)).received, 1)
    assert.equal((await collect(folder, staff, seen)).received, 0)
    assert.equal((await collect(folder, staff)).duplicates, 1)
    assert.deepEqual(await listInbox(), before)
  } finally {
    await unlink(name)
    await rmdir(folder)
  }
})
