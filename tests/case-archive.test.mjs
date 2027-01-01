import { test, after, mock } from "node:test"
import { readFile } from "node:fs/promises"
import assert from "node:assert/strict"
import { neon } from "./helpers/drivers.mjs"
import { db, seed, staff, demo, objects } from "./helpers/inbox.mjs"
import { capture, rehearse } from "../scripts/case-archive.mjs"
const { approveDraft } = await import("../lib/server/follow-up.ts")
const { receiveMail } = await import("../lib/server/mail.ts")
mock.timers.enable({ apis: ["Date"], now: Date.parse("2026-12-31T18:00:00Z") })
after(() => db.close())

test("pilot archive preserves the approved draft, evidence and raw mail without login material", async () => {
  const [birch] = await seed()
  for (const m of [
    "002_sessions",
    "003_staff_admin",
    "004_mail",
    "005_gmail",
  ]) {
    await db.exec(
      await readFile(new URL("../db/" + m + ".sql", import.meta.url), "utf8")
    )
  }
  await approveDraft(birch, staff)
  await receiveMail(
    new File([await demo("mail/birchway.eml")], "copy.eml"),
    staff
  )
  const archive = await capture(neon(), (key) => objects.get(key))
  assert.doesNotMatch(archive.rows.staff, /access_hash/)
  for (const name of [
    "gmail_link",
    "gmail_consent",
    "administrators",
    "staff_sessions",
  ])
    assert(!Object.hasOwn(archive.rows, name))
  const counts = await rehearse(archive)
  assert.equal(counts.files, 9)
  assert.equal(counts.submissions, 2)
  assert.equal(counts.broker_messages, 1)
  assert.equal(counts.mail_received, 1)
  assert.equal(counts.gmail_release, 0)
  archive.files[Object.keys(archive.files)[0]] = "AA=="
  await assert.rejects(rehearse(archive), /file integrity/)
  await assert.rejects(
    capture(neon(), () => Buffer.from("changed")),
    /file integrity/
  )
})
