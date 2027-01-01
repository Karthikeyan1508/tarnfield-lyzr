// Run manually after deployment or against a restored copy. No application
// writes, staff logins, key output, object paths or exported customer data.
import env from "@next/env"
import { database, mode, readObject } from "../lib/server/workspace.ts"
import { guide } from "../reference/appetite.ts"

async function deployment() {
  const origin = "https://tarnfield-lyzr.onrender.com"
  for (const path of [
    "/",
    "/ocr/worker.min.js",
    "/ocr/eng.traineddata.gz",
    "/ocr/tesseract-core-lstm.wasm.js",
  ]) {
    const res = await fetch(origin + path, {
      method: "HEAD",
      redirect: "error",
      signal: AbortSignal.timeout(65000),
    })
    if (!res.ok) throw Error()
  }
  for (const op of ["session", "staff-list", "mail-list", "operations"]) {
    const res = await fetch(origin + "/api/workspace?op=" + op, {
      method: "POST",
      redirect: "error",
      headers: { Origin: origin, "X-Tarnfield": "workspace" },
      signal: AbortSignal.timeout(30000),
    })
    if (
      res.status !== 401 ||
      !res.headers.get("cache-control")?.includes("no-store")
    )
      throw Error()
  }
  console.log(
    "Hosted pilot and OCR assets available. Private views require a session."
  )
}

async function evidence() {
  env.loadEnvConfig(process.cwd(), false, { info() {}, error() {} })
  if (mode() !== "connected") throw Error()
  const db = database()
  const [rows, documents] = await db.transaction(
    [
      db.query(
        `select
 (select count(*) from tarnfield.submissions) as cases,
 (select count(*) from tarnfield.audit_events) as events,
 (select count(*) from tarnfield.mail_received) as messages,
 (select count(*) from tarnfield.pilot_outbox) as simulations,
 (select min(received_at)::date from tarnfield.submissions) as oldest_case,
 (select min(received_at)::date from tarnfield.mail_received) as oldest_mail,
 (select count(*) from tarnfield.staff_sessions where expires_at<=now()) as expired_sessions,
 exists(select from tarnfield.guide_versions where version=$1 and rules=$2::jsonb) as matching_guide,
 (select count(*) from tarnfield.submissions s where not exists(select from tarnfield.reviews r where r.submission_id=s.id)) as missing_reviews,
 (select count(*) from tarnfield.mail_received m where not exists(select from tarnfield.mail_applied a where a.mail_id=m.id)) as pending`,
        [guide.version, JSON.stringify(guide)]
      ),
      db.query(
        "select object_key,sha256,byte_length from tarnfield.documents union all select 'mail/'||id,digest,null from tarnfield.mail_received"
      ),
    ],
    { isolationLevel: "RepeatableRead", readOnly: true }
  )
  const [inventory] = rows
  console.log("Read-only inventory", inventory)
  if (!inventory.matching_guide || Number(inventory.missing_reviews))
    throw Error()
  let checked = 0
  for (const doc of documents) {
    const data = await readObject(doc.object_key, doc.sha256)
    if (doc.byte_length != null && doc.byte_length !== data.length)
      throw Error()
    checked++
  }
  console.log("Verified private file digests:", checked)
}
try {
  if (process.argv.includes("--hosted")) await deployment()
  else await evidence()
} catch {
  console.error(
    "Verification failed. Check service health, migration state, guide, and storage before continuing."
  )
  process.exitCode = 1
}
