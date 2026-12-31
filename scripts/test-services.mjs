import assert from "node:assert/strict"
import { readFile, readdir } from "node:fs/promises"
import { spawn } from "node:child_process"
import { once } from "node:events"
import { setTimeout as sleep } from "node:timers/promises"
import { createHash } from "node:crypto"
import nextEnv from "@next/env"
import { neon } from "@neondatabase/serverless"

nextEnv.loadEnvConfig(process.cwd())
const key = process.env.TARNFIELD_STAFF_KEY
if (!key || !process.env.DATABASE_URL || !process.env.AWS_ENDPOINT_URL_S3)
  throw Error(
    "Configure the Neon environment and an authorized TARNFIELD_STAFF_KEY first."
  )
const port = 3412
const base = "http://127.0.0.1:" + port
process.env.NO_PROXY = [process.env.NO_PROXY, "localhost", "127.0.0.1"]
  .filter(Boolean)
  .join(",")
process.env.no_proxy = process.env.NO_PROXY
const child = spawn(
  process.execPath,
  [
    "--use-env-proxy",
    "node_modules/next/dist/bin/next",
    "start",
    "--hostname",
    "127.0.0.1",
    "--port",
    String(port),
  ],
  { stdio: "inherit" }
)
let cookie = ""
async function request(op, body, expected = 200) {
  const response = await fetch(base + "/api/workspace?op=" + op, {
    method: "POST",
    headers: { "X-Tarnfield": "workspace", Cookie: cookie, Origin: base },
    body,
    signal: AbortSignal.timeout(120000),
  })
  if (response.status !== expected)
    throw Error(op + " expected HTTP " + expected + ", got " + response.status)
  if (op === "login" && response.ok) {
    const header = response.headers.get("set-cookie")
    assert.match(header, /HttpOnly/i)
    cookie = header.split(";")[0]
  }
  return response
}
const cedar = process.argv.includes("--cedar")
const original = new URL(
  cedar ? "../public/demo/submissions/TF-1043/" : "../public/demo/intake/",
  import.meta.url
)
const files = await Promise.all(
  (await readdir(original)).map(
    async (name) => new File([await readFile(new URL(name, original))], name)
  )
)
function form() {
  const f = new FormData()
  for (const file of files) f.append("files", file)
  return f
}
function sha(data) {
  return createHash("sha256").update(data).digest("hex")
}
async function run() {
  for (let i = 0; i < 100; i++) {
    if (child.exitCode !== null) throw Error("App did not start")
    try {
      if ((await fetch(base)).ok) break
    } catch {}
    await sleep(150)
  }
  assert.equal(child.exitCode, null)
  assert.equal((await fetch(base)).status, 200)
  console.log("PASS GET / 200")
  await request("download", "unauthenticated", 401)
  console.log("PASS private document access blocked without sign-in (401)")
  const session = await (await request("login", key)).json()
  assert.equal(session.staff.role, "assistant")
  console.log("PASS staff sign-in and database inbox read (200)")
  const fingerprint = (
    await Promise.all(
      files.map(async (file) => sha(new Uint8Array(await file.arrayBuffer())))
    )
  )
    .sort()
    .join(".")
  let row = session.records.find(
    (row) => row.packet.fingerprint === fingerprint
  )
  if (!row) {
    row = await (await request("import", form(), 201)).json()
    console.log("PASS uploaded 4 files and saved one submission (201)")
  } else console.log("PASS existing synthetic packet found, reusing it")
  await request("import", form(), 422)
  console.log("PASS duplicate packet blocked (422)")
  await request("logout")
  cookie = ""
  await request("session", undefined, 401)
  await request("login", key)
  const loaded = (await (await request("session")).json()).records.find(
    (r) => r.id === row.id
  )
  assert.equal(
    loaded.packet.name,
    cedar ? "Cedar Books LLC" : "Birchway Office Supply"
  )
  const review = loaded.remote.result
  if (cedar) {
    assert.equal(review.propertyUSD, 10_000_000)
    assert.equal(loaded.packet.glUSD, 2_000_000)
    assert.equal(loaded.packet.claimCount, 0)
    assert.equal(review.finding, "STANDARD_REVIEW")
  } else {
    assert.equal(review.finding, "HOLD")
    assert.ok(review.issues.includes("VALUE_CONFLICT"))
  }
  console.log(
    "PASS fresh session restored " +
      loaded.id +
      " · " +
      review.finding +
      " · " +
      (review.issues.join(", ") || review.ruleIds.join(", "))
  )
  const sql = neon(process.env.DATABASE_URL)
  const [counts] = await sql.query(
    `select (select count(*)::int from tarnfield.evidence where review_id=r.id) as citations,
 (select count(*)::int from tarnfield.documents where submission_id=r.submission_id) as documents,
 (select count(*)::int from tarnfield.audit_events where review_id=r.id and event='intake_reviewed') as events,
 (select count(*)::int from tarnfield.decisions where review_id=r.id) as decisions
 from tarnfield.reviews r where id=$1`,
    [loaded.remote.reviewId]
  )
  assert.equal(counts.documents, 4)
  assert.equal(counts.events, 1)
  assert.equal(counts.decisions, 0)
  assert.ok(counts.citations >= 12)
  console.log(
    "PASS Neon Postgres · " +
      counts.documents +
      " documents · " +
      counts.citations +
      " citations · 1 audit event · 0 decisions"
  )
  for (const file of files) {
    const source = new Uint8Array(await file.arrayBuffer())
    const id = loaded.remote.docs[sha(source)]
    assert.ok(id)
    const download = await request("download", id)
    assert.equal(sha(new Uint8Array(await download.arrayBuffer())), sha(source))
    console.log(
      "PASS private download · " +
        file.name +
        " · " +
        source.length +
        " bytes · SHA-256 matches"
    )
  }
  await request("logout")
  console.log("PASS Neon Object Storage · 4/4 originals match")
}
try {
  await run()
} catch (e) {
  console.error(
    "FAIL",
    e.name,
    e.code ?? "",
    e.message.split("postgres:")[0].slice(0, 140)
  )
  process.exitCode = 1
} finally {
  if (child.exitCode === null) {
    const exit = once(child, "exit")
    child.kill("SIGTERM")
    await exit
  }
}
