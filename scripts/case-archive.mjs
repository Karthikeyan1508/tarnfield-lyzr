// Small, logical business-record snapshot for the synthetic pilot. Never restore
// into a configured database. Only migration files from this checkout execute.
import { createHash } from "node:crypto"
import { readFile } from "node:fs/promises"
import { PGlite } from "@electric-sql/pglite"

const tables = [
  "staff",
  "guide_versions",
  "staff_history",
  "submissions",
  "documents",
  "reviews",
  "evidence",
  "decisions",
  "broker_messages",
  "audit_events",
  "mail_received",
  "mail_applied",
  "pilot_outbox",
  "gmail_release",
  "gmail_accepted",
]
const limit = 64 * 1024 * 1024
function requireValid(ok, what) {
  if (!ok) throw new Error("Archive check failed: " + what)
}
function rowsSQL(name) {
  // Keep dates and large integer identifiers in PostgreSQL's own text format.
  const fields = name === "staff" ? "id,name,role" : "*"
  return `select coalesce(jsonb_agg(to_jsonb(t) order by to_jsonb(t)::text collate "C"),'[]')::text as data
    from (select ${fields} from tarnfield.${name}) t`
}
const objectsSQL = `select object_key,sha256,byte_length from tarnfield.documents
  union all select 'mail/'||id,digest,null from tarnfield.mail_received`
function verifyBytes(row, bytes) {
  requireValid(
    (row.byte_length == null || bytes.length === row.byte_length) &&
      createHash("sha256").update(bytes).digest("hex") === row.sha256,
    "file integrity"
  )
}
export async function capture(db, readObject) {
  const results = await db.transaction(
    [...tables.map((name) => db.query(rowsSQL(name))), db.query(objectsSQL)],
    { isolationLevel: "RepeatableRead", readOnly: true }
  )
  const objects = results.pop()
  const rows = Object.fromEntries(
    tables.map((name, i) => [name, results[i][0].data])
  )
  const files = {}
  let size = Buffer.byteLength(JSON.stringify(rows))
  requireValid(size <= limit, "pilot size limit")
  for (const row of objects) {
    requireValid(
      /^(intake\/[a-f0-9-]{36}\/|mail\/)[a-f0-9-]{36}$/.test(row.object_key),
      "object reference"
    )
    const bytes = Buffer.from(await readObject(row.object_key, row.sha256))
    verifyBytes(row, bytes)
    size += bytes.length
    requireValid(size <= limit, "pilot size limit")
    files[row.object_key] = bytes.toString("base64")
  }
  return { format: 1, rows, files }
}

export async function rehearse({ format, rows, files }) {
  requireValid(
    format === 1 && Object.keys(rows).length === tables.length,
    "format"
  )
  const copy = new PGlite()
  try {
    for (const file of [
      "001_intake",
      "002_sessions",
      "003_staff_admin",
      "004_mail",
      "005_gmail",
    ]) {
      await copy.exec(
        await readFile(
          new URL("../db/" + file + ".sql", import.meta.url),
          "utf8"
        )
      )
    }
    // Load historical decisions and approvals without issuing new decisions
    // or synthesizing duplicate audit events. Foreign keys remain enforced.
    await copy.exec(`alter table tarnfield.decisions disable trigger human_authority;
      alter table tarnfield.decisions disable trigger log_decision;
      alter table tarnfield.broker_messages disable trigger log_message;`)
    const counts = {}
    for (const name of tables) {
      const sql =
        name === "staff"
          ? `insert into tarnfield.staff(id,name,role,active,access_hash)
          select id,name,role,false,encode(sha256(gen_random_uuid()::text::bytea),'hex')
          from jsonb_to_recordset($1::jsonb) as t(id uuid,name text,role text)`
          : `insert into tarnfield.${name} overriding system value
           select * from jsonb_populate_recordset(null::tarnfield.${name},$1::jsonb)`
      const result = await copy.query(sql, [rows[name]])
      counts[name] = result.affectedRows
      const saved = (await copy.query(rowsSQL(name))).rows[0].data
      requireValid(saved === rows[name], name)
    }
    await copy.exec(`alter table tarnfield.decisions enable trigger human_authority;
      alter table tarnfield.decisions enable trigger log_decision;
      alter table tarnfield.broker_messages enable trigger log_message;`)
    const active = await copy.query(`select 1 from tarnfield.staff where active
      union all select 1 from tarnfield.gmail_link
      union all select 1 from tarnfield.staff_sessions
      union all select 1 from tarnfield.administrators`)
    requireValid(!active.rows.length, "restored access")
    const docs = (await copy.query(objectsSQL)).rows
    requireValid(docs.length === Object.keys(files).length, "file inventory")
    for (const row of docs) {
      requireValid(typeof files[row.object_key] === "string", "missing file")
      verifyBytes(row, Buffer.from(files[row.object_key], "base64"))
    }
    return { ...counts, files: docs.length }
  } finally {
    await copy.close()
  }
}
