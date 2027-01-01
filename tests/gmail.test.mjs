import { test, after, mock } from "node:test"
import { readFile } from "node:fs/promises"
import { randomBytes, randomUUID, createHash } from "node:crypto"
import assert from "node:assert/strict"
import PostalMime from "postal-mime"
import { db, staff, seed, demo, listInbox } from "./helpers/inbox.mjs"
mock.timers.enable({ apis: ["Date"], now: Date.parse("2026-12-31T18:00:00Z") })
const { beginGmail, finishGmail, gmailAccess, disconnectGmail, gmailStatus } =
  await import("../lib/server/gmail-auth.ts")
const { syncGmail } = await import("../lib/server/gmail-sync.ts")
const { sendGmail, mailbox, readMailText, processMail } =
  await import("../lib/server/mail.ts")
const { approveDraft } = await import("../lib/server/follow-up.ts")
const { startSession, endSession } = await import("../lib/server/sessions.ts")
const [birch, cedar] = await seed(3, "example.org")
for (const file of [
  "002_sessions",
  "003_staff_admin",
  "004_mail",
  "005_gmail",
  "005_gmail",
])
  await db.exec(
    await readFile(new URL("../db/" + file + ".sql", import.meta.url), "utf8")
  )
const admin = {
  id: randomUUID(),
  role: "compliance",
  administrator: true,
  name: "Test admin",
}
const hash = (s) => createHash("sha256").update(s).digest("hex")
const key = randomBytes(32).toString("hex")
await db.query(
  "insert into tarnfield.staff(id,name,role,access_hash) values($1,$2,$3,$4)",
  [admin.id, admin.name, admin.role, hash(key)]
)
await db.query("insert into tarnfield.administrators(staff_id) values($1)", [
  admin.id,
])
const session = await startSession(admin, key, "")
const other = await startSession(admin, key, "")
const origin = "https://tarnfield.example"
const account = "team@example.org"
const refresh = randomBytes(32).toString("hex")
const settings = {
  GMAIL_CLIENT_ID: "test-client",
  GMAIL_CLIENT_SECRET: "test-only",
  GMAIL_ORIGIN: origin,
  GMAIL_TOKEN_KEY: randomBytes(32).toString("hex"),
  GMAIL_MAILBOX: account,
  GMAIL_BROKERS: "mira@example.org,jordan@example.org",
  GMAIL_SEND_ENABLED: "1",
}
for (const name of Object.keys(settings)) delete process.env[name]
const messages = []
for (const name of ["birchway", "cedar"]) {
  const mail = (await demo("mail/" + name + ".eml"))
    .toString()
    .replace("@summit.example", "@example.org")
  messages.push(mail)
}
messages.push(messages[0].replace("mira@", "wrong@"))
const sent = []
let offline = false
let profile = account,
  challenge = "",
  revoked = 0
const google = mock.method(globalThis, "fetch", async (url, init) => {
  const u = new URL(url)
  if (u.hostname === "oauth2.googleapis.com") {
    if (u.pathname === "/revoke") {
      revoked++
      return Response.json({})
    }
    assert.equal(u.pathname, "/token")
    if (init.body.get("grant_type") === "authorization_code") {
      assert.equal(
        createHash("sha256")
          .update(init.body.get("code_verifier"))
          .digest("base64url"),
        challenge
      )
    } else assert.equal(init.body.get("refresh_token"), refresh)
    return Response.json({
      access_token: "ephemeral",
      refresh_token: refresh,
      scope:
        "https://www.googleapis.com/auth/gmail.readonly https://www.googleapis.com/auth/gmail.send",
    })
  }
  assert.equal(u.hostname, "gmail.googleapis.com")
  assert.equal(init.headers.Authorization, "Bearer ephemeral")
  if (u.pathname.endsWith("/profile"))
    return Response.json({ emailAddress: profile })
  if (u.pathname.endsWith("/messages")) {
    assert.match(u.searchParams.get("q"), /in:inbox label:Tarnfield/)
    return Response.json({
      messages: messages.map((_, i) => ({ id: String(i) })),
    })
  }
  if (u.pathname.endsWith("/send")) {
    sent.push(
      await PostalMime.parse(
        Buffer.from(JSON.parse(init.body).raw, "base64url")
      )
    )

    if (offline) throw Error("connection lost")
    return Response.json({ id: "accepted-by-gmail" })
  }
  const id = u.pathname.split("/").at(-1)
  assert.equal(u.searchParams.get("format"), "raw")
  return Response.json({
    id,
    labelIds: ["INBOX"],
    raw: Buffer.from(messages[Number(id)]).toString("base64url"),
  })
})
after(async () => {
  google.mock.restore()
  await db.close()
})
async function consent(s = session) {
  const { url } = await beginGmail(admin, s, origin)
  const u = new URL(url)
  assert.equal(u.origin, "https://accounts.google.com")
  assert.equal(u.searchParams.get("redirect_uri"), origin + "/gmail/callback")
  assert.equal(u.searchParams.get("code_challenge_method"), "S256")
  assert.equal(u.searchParams.get("access_type"), "offline")
  challenge = u.searchParams.get("code_challenge")
  return { state: u.searchParams.get("state"), code: "test" }
}
test("unconfigured, wrong administrator, wrong origin, replayed and signed-out consent fail safely", async () => {
  assert.equal((await gmailStatus()).state, "unconfigured")
  await assert.rejects(consent())
  Object.assign(process.env, settings)
  await assert.rejects(beginGmail(staff, session, origin))
  await assert.rejects(beginGmail(admin, session, "https://wrong.example"))
  const wrong = await consent()
  await assert.rejects(finishGmail(admin, other, origin, wrong))
  await assert.rejects(
    finishGmail(admin, session, origin, { ...wrong, state: "mismatch" })
  )
  const abandoned = await consent(other)
  await endSession(other)
  await assert.rejects(finishGmail(admin, other, origin, abandoned))
  assert.equal(google.mock.callCount(), 0)
  profile = "wrong@example.org"
  await assert.rejects(
    finishGmail(admin, session, origin, await consent()),
    /designated/
  )
  profile = account
  const data = await consent()
  await finishGmail(admin, session, origin, data)
  await assert.rejects(finishGmail(admin, session, origin, data))
  const [row] = (await db.query("select * from tarnfield.gmail_link")).rows
  assert(!JSON.stringify(row).includes(refresh))
  assert.equal((await gmailStatus()).delivery, true)
  process.env.GMAIL_TOKEN_KEY = randomBytes(32).toString("hex")
  await assert.rejects(gmailAccess())
  Object.assign(process.env, settings)
})
test("Gmail sync keeps both cases unchanged, ignores wrong senders and repeated IDs, exposes readable mail", async () => {
  const before = await listInbox()
  process.env.GMAIL_BROKERS = ""
  await assert.rejects(syncGmail(staff, {}), /approved test broker/)
  assert.equal((await gmailStatus()).delivery, false)
  Object.assign(process.env, settings)
  await assert.rejects(syncGmail(admin, {}))
  assert.deepEqual(await syncGmail(staff, {}), {
    received: 2,
    skipped: 1,
    existing: 0,
    next: undefined,
  })
  assert.equal((await syncGmail(staff, {})).existing, 2)
  const mail = await mailbox()
  assert.equal(mail.length, 2)
  for (const item of mail) {
    assert(item.gmail)
    const birchway = item.reference === "TF-1047"
    assert.match(
      (await readMailText(item.id)).text,
      birchway ? /10,800,000/ : /zero/i
    )
    const preview = await processMail(
      { id: item.id, reason: "Called listed test broker" },
      staff,
      false
    )
    assert.match(preview.title, birchway ? /Birchway/ : /Cedar/)
  }
  assert.deepEqual(await listInbox(), before)
})
const send = {
  approvalId: birch.runId,
  reviewId: birch.reviewId,
  recipient: "mira@example.org",
  confirm: true,
}
test("only one exact human-approved Birchway draft is submitted, Cedar has no draft", async () => {
  await assert.rejects(sendGmail(send, staff))
  await approveDraft(birch, staff)
  await assert.rejects(
    sendGmail({ ...send, recipient: "jordan@example.org" }, staff)
  )
  await assert.rejects(sendGmail({ ...send, confirm: false }, staff))
  await assert.rejects(sendGmail({ ...send, body: "unapproved" }, staff))
  await assert.rejects(sendGmail(send, admin))
  await assert.rejects(
    sendGmail(
      {
        ...send,
        reviewId: cedar.reviewId,
        approvalId: cedar.runId,
        recipient: "jordan@example.org",
      },
      staff
    )
  )
  process.env.GMAIL_SEND_ENABLED = "0"
  await assert.rejects(sendGmail(send, staff))
  process.env.GMAIL_SEND_ENABLED = "1"
  assert.equal(sent.length, 0)
  const results = await Promise.allSettled([
    sendGmail(send, staff),
    sendGmail(send, staff),
  ])
  assert.equal(
    results.filter((x) => x.status === "fulfilled").length,
    1,
    results.find((x) => x.status === "rejected")?.reason?.message
  )
  assert.equal(sent.length, 1)
  assert.equal(sent[0].subject, birch.subject)
  assert.equal(sent[0].text.trimEnd(), birch.body.trimEnd())
  assert.equal(sent[0].to[0].address, send.recipient)
  assert.equal(
    (await mailbox()).find((m) => m.id === birch.runId).status,
    "accepted"
  )
})
test("an interrupted Gmail response remains in history and a second release cannot send", async () => {
  const copy = { ...birch, reviewId: randomUUID(), runId: randomUUID() }
  const submission = randomUUID()
  await db.query(
    "insert into tarnfield.submissions(id,applicant,created_by,fingerprint,reference) select $1,applicant,created_by,'delivery-drill',reference from tarnfield.submissions where number=1",
    [submission]
  )
  await db.query(
    "insert into tarnfield.reviews(id,submission_id,revision,guide_version,reviewed_on,packet,result) select $1,$2,1,guide_version,reviewed_on,packet,result from tarnfield.reviews where id=$3",
    [copy.reviewId, submission, birch.reviewId]
  )
  await db.query(
    "insert into tarnfield.audit_events(review_id,actor_id,event,detail) select $1,actor_id,event,jsonb_set(detail,'{runId}',to_jsonb($2::text)) from tarnfield.audit_events where review_id=$3 and event='broker_agent_completed'",
    [copy.reviewId, copy.runId, birch.reviewId]
  )
  await approveDraft(copy, staff)
  const payload = { ...send, reviewId: copy.reviewId, approvalId: copy.runId }
  offline = true
  await assert.rejects(sendGmail(payload, staff), /unconfirmed/)
  offline = false
  await assert.rejects(sendGmail(payload, staff), /already released/)
  assert.equal(sent.length, 2)
  assert.equal(
    (await mailbox()).find((m) => m.id === copy.runId).status,
    "uncertain"
  )
})
test("disconnect removes the stored grant, disables imports and requests Google revocation", async () => {
  await assert.rejects(disconnectGmail(staff))
  assert.deepEqual(await disconnectGmail(admin), { revoked: true })
  assert.equal(revoked, 1)
  assert.equal((await gmailStatus()).state, "disconnected")
  await assert.rejects(syncGmail(staff, {}))
})
