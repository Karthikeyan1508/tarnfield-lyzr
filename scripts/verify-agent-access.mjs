// Reads an existing synthetic review through Next.js. No writes or paid calls.
import nextEnv from "@next/env"
import { spawn } from "node:child_process"
import { once } from "node:events"
import { setTimeout as sleep } from "node:timers/promises"
import assert from "node:assert/strict"
import { readSources } from "../lib/server/sources.ts"
import { randomUUID } from "node:crypto"

nextEnv.loadEnvConfig(process.cwd())
const key = process.env.TARNFIELD_STAFF_KEY
if (!key || !process.env.DATABASE_URL)
  throw Error("Configure Neon and TARNFIELD_STAFF_KEY first.")
const child = spawn(
  process.execPath,
  [
    "--use-env-proxy",
    "node_modules/next/dist/bin/next",
    "start",
    "-H",
    "127.0.0.1",
    "-p",
    "3427",
  ],
  { stdio: "inherit" }
)
const url = "http://127.0.0.1:3427"
let cookie = ""
async function send(op, body, expected = 200) {
  const r = await fetch(url + "/api/workspace?op=" + op, {
    method: "POST",
    headers: { origin: url, cookie, "X-Tarnfield": "workspace" },
    body,
    redirect: "error",
  })
  assert.equal(r.status, expected, op + " returned HTTP " + r.status)
  if (op === "login") cookie = r.headers.get("set-cookie").split(";")[0]
  return r
}
try {
  for (let i = 0; i < 100; i++) {
    assert.equal(child.exitCode, null)
    try {
      if ((await fetch(url)).ok) break
    } catch {}
    await sleep(150)
  }
  assert.equal(child.exitCode, null)
  await send("document-status", randomUUID(), 401)
  await send("document-read", randomUUID(), 401)
  console.log("PASS anonymous access denied")
  const { records } = await (await send("login", key)).json()
  const record = records.find(
    (r) =>
      r.packet.reference === "TF-1047" &&
      r.packet.name === "Birchway Office Supply"
  )
  assert.ok(record, "Add the synthetic Birchway case first.")
  const id = record.remote.reviewId
  await send("document-status", "not-an-id", 422)
  const status = await (await send("document-status", id)).json()
  assert.equal(status.canRun, true)
  console.log("PASS staff access to the saved Neon review · " + record.id)
  if (!status.configured) {
    // Check the failed readiness branch without calling the inference operation.
    console.log("SETUP NEEDED · Lyzr configuration missing")
  } else console.log("PASS Lyzr settings present")
  const files = await Promise.all(
    record.packet.attachments.map(async (doc) => {
      const r = await send("download", record.remote.docs[doc.hash])
      return new File([await r.blob()], doc.filename)
    })
  )
  const docs = await readSources(files)
  assert.ok(
    docs.some((d) => d.sources.some((s) => s.text.includes("$8,400,000")))
  )
  assert.ok(
    docs.some((d) =>
      d.sources.some(
        (s) => s.location === "Locations!F10" && s.text === "10800000"
      )
    )
  )
  console.log(
    "PASS four private originals · application $8,400,000 · Locations!F10 $10,800,000"
  )
  await send("logout")
  console.log("PASS read-only preflight · no Lyzr call or database write")
} catch (e) {
  console.error(
    "Preflight failed",
    e.name,
    e.code ?? "",
    e.code === "ERR_ASSERTION"
      ? e.message.slice(0, 120)
      : "Check the app and network."
  )
  process.exitCode = 1
} finally {
  if (child.exitCode === null) {
    const exit = once(child, "exit")
    child.kill("SIGTERM")
    await exit
  }
}
