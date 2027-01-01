import { test, after } from "node:test"
import { PGlite } from "@electric-sql/pglite"
import assert from "node:assert/strict"
import { readFile } from "node:fs/promises"
import { createHash } from "node:crypto"
import { db, seed, objects, staff, demo, listInbox } from "./helpers/inbox.mjs"
const { receiveMail } = await import("../lib/server/mail.ts")
const { persist } = await import("../lib/server/workspace.ts")
after(() => db.close())
test("isolated recovery of both submissions, evidence, history and pending broker mail", async () => {
  await seed()
  for (const name of [
    "002_sessions",
    "003_staff_admin",
    "004_mail",
    "005_gmail",
  ]) {
    await db.exec(
      await readFile(new URL("../db/" + name + ".sql", import.meta.url), "utf8")
    )
  }
  const mail = new File([await demo("mail/birchway.eml")], "reply.eml")
  const before = await listInbox()
  const attempts = await Promise.allSettled(
    Array.from({ length: 8 }, () => receiveMail(mail, staff))
  )
  assert.equal(attempts.filter((r) => r.status === "fulfilled").length, 1)
  assert.deepEqual(await listInbox(), before)
  assert.equal(objects.size, 9)
  const snapshot = await db.dumpDataDir()
  const files = structuredClone(objects)
  const restored = await PGlite.create({ loadDataDir: snapshot })
  try {
    for (const table of [
      "submissions",
      "documents",
      "reviews",
      "evidence",
      "audit_events",
      "mail_received",
    ]) {
      const query = "select * from tarnfield." + table + " order by 1,2"
      const rows = (await db.query(query)).rows
      assert(rows.length > 0)
      assert.deepEqual((await restored.query(query)).rows, rows)
    }
    const all = (
      await restored.query(
        "select object_key,sha256 from tarnfield.documents union all select 'mail/'||id,digest from tarnfield.mail_received"
      )
    ).rows
    assert.equal(files.size, all.length)
    for (const row of all)
      assert.equal(
        createHash("sha256").update(files.get(row.object_key)).digest("hex"),
        row.sha256
      )
    await assert.rejects(
      restored.exec("update tarnfield.audit_events set event='changed'")
    )
  } finally {
    await restored.close()
  }
})
test("an invalid scanner setting blocks both direct and email imports before storage", async () => {
  const saved = process.env.TARNFIELD_CLAMD_PORT
  const count = objects.size
  try {
    process.env.TARNFIELD_CLAMD_PORT = "invalid"
    const app = new File(
      [await demo("intake/application.pdf")],
      "application.pdf"
    )
    const mail = new File([await demo("mail/cedar.eml")], "cedar.eml")
    await assert.rejects(persist([app], "", staff), /scanner/)
    await assert.rejects(receiveMail(mail, staff), /scanner/)
    assert.equal(objects.size, count)
  } finally {
    if (saved === undefined) delete process.env.TARNFIELD_CLAMD_PORT
    else process.env.TARNFIELD_CLAMD_PORT = saved
  }
})
