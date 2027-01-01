import { readFile } from "node:fs/promises"
import { createHash, randomBytes } from "node:crypto"
import { Client } from "pg"
import nextEnv from "@next/env"
import { guide } from "../reference/appetite.ts"

nextEnv.loadEnvConfig(process.cwd())
const [op, role, ...args] = process.argv.slice(2)
const url = process.env.DATABASE_URL_UNPOOLED
if (!url || new URL(url).hostname.includes("-pooler."))
  throw Error(
    "Provide DATABASE_URL_UNPOOLED from neon deploy for administrative work."
  )
const db = new Client({ connectionString: url, connectionTimeoutMillis: 10000 })
try {
  await db.connect()
  if (op === "migrate") {
    await db.query("begin")
    await db.query("select pg_advisory_xact_lock(1748203)")
    const { rows } = await db.query(
      "select to_regclass('tarnfield.guide_versions') as installed"
    )
    if (!rows[0].installed)
      await db.query(
        await readFile(new URL("../db/001_intake.sql", import.meta.url), "utf8")
      )
    await db.query(
      "insert into tarnfield.guide_versions (version,rules) values ($1,$2) on conflict do nothing",
      [guide.version, guide]
    )
    const check = await db.query(
      "select 1 from tarnfield.guide_versions where version=$1 and rules=$2::jsonb",
      [guide.version, guide]
    )
    if (!check.rowCount)
      throw Error("Existing guide differs. Create a new version.")
    await db.query(
      await readFile(new URL("../db/002_sessions.sql", import.meta.url), "utf8")
    )
    await db.query(
      await readFile(
        new URL("../db/003_staff_admin.sql", import.meta.url),
        "utf8"
      )
    )
    await db.query(
      await readFile(new URL("../db/004_mail.sql", import.meta.url), "utf8")
    )
    await db.query(
      await readFile(new URL("../db/005_gmail.sql", import.meta.url), "utf8")
    )
    await db.query("commit")
    console.log("Tarnfield schema ready · " + guide.version)
  } else if (
    op === "staff" &&
    args.join(" ").trim() &&
    ["assistant", "underwriter", "senior", "cuo", "compliance"].includes(role)
  ) {
    const token = randomBytes(32).toString("hex")
    await db.query(
      "insert into tarnfield.staff(name,role,access_hash) values($1,$2,$3)",
      [args.join(" "), role, createHash("sha256").update(token).digest("hex")]
    )
    console.log(
      "Private staff access key (shown once, store securely)\n" + token
    )
  } else
    throw Error(
      "Usage: npm run db:migrate or npm run staff:add -- assistant 'Name'"
    )
} catch (e) {
  console.error("Database setup failed", e.code ?? e.message)
  process.exitCode = 1
} finally {
  await db.end()
}
