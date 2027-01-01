import { readdir, readFile, lstat, realpath, mkdir } from "node:fs/promises"
import { join, resolve } from "node:path"
import { pathToFileURL } from "node:url"
import { setTimeout as wait } from "node:timers/promises"
import { createHash } from "node:crypto"
import nextEnv from "@next/env"
import { authenticate, database, mode } from "../lib/server/workspace.ts"
import { receiveMail } from "../lib/server/mail.ts"

// Read complete files in a dedicated local folder. Leave originals in place.
// The mailbox digest also covers a restart or a concurrent browser import.
export async function collect(folder, actor, seen = new Map()) {
  if (actor?.role !== "assistant") throw Error("Assistant access required")
  if ((await lstat(folder)).isSymbolicLink())
    throw Error("Choose a private folder")
  const root = await realpath(folder)
  const results = { received: 0, duplicates: 0, skipped: 0 }
  for (const entry of await readdir(root, { withFileTypes: true })) {
    if (!entry.isFile() || !entry.name.toLowerCase().endsWith(".eml")) continue
    const path = join(root, entry.name)
    try {
      const stat = await lstat(path)
      const signature = stat.size + ":" + stat.mtimeMs
      if (seen.get(entry.name) === signature) continue
      if (!stat.isFile() || stat.size > 22 * 1024 * 1024) {
        results.skipped++
        continue
      }
      const bytes = await readFile(path)
      if (bytes.length !== stat.size) continue
      const digest = createHash("sha256").update(bytes).digest("hex")
      const [existing] = await database().query(
        "select 1 from tarnfield.mail_received where digest=$1",
        [digest]
      )
      if (existing) results.duplicates++
      else {
        await receiveMail(new File([bytes], entry.name), actor)
        results.received++
      }
      seen.set(entry.name, signature)
    } catch {
      results.skipped++
    }
  }
  return results
}

if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href
) {
  nextEnv.loadEnvConfig(process.cwd(), false, { info() {}, error() {} })
  const folder = resolve(".broker-mail")
  const seen = new Map()
  const watch = process.argv.includes("--watch")
  try {
    if (mode() !== "connected") throw Error()
    await mkdir(folder, { recursive: true, mode: 0o700 })
    console.log(
      "Synthetic email pickup from .broker-mail. No automatic approvals or delivery."
    )
    do {
      const entries = await readdir(folder, { withFileTypes: true })
      if (!watch || entries.some((e) => e.isFile() && /\.eml$/i.test(e.name))) {
        const actor = await authenticate(process.env.TARNFIELD_STAFF_KEY ?? "")
        const result = await collect(folder, actor, seen)
        if (!watch || Object.values(result).some(Boolean)) console.log(result)
      }
      if (watch) await wait(60000)
    } while (watch)
  } catch {
    console.error(
      "Pickup stopped. Check the local assistant key, mailbox folder and workspace connection."
    )
    process.exitCode = 1
  }
}
