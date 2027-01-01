import { mkdir, stat, writeFile } from "node:fs/promises"
import { join } from "node:path"

// Empty, local timestamp files only. Losing the cache delays a scan but
// cannot lose a submission. The durable requests remain in Neon.
const dir = join(process.cwd(), ".next", "cache", "tarnfield")
type Mark = "wake" | "checking" | "checked" | "failed"
function path(mark: Mark) {
  const pid = process.env.TARNFIELD_LOCAL_WORKER
  return pid && /^\d+$/.test(pid) ? join(dir, pid + "-" + mark) : null
}
export async function touch(mark: Mark) {
  const file = path(mark)
  if (!file) return false
  try {
    await mkdir(dir, { recursive: true })
    await writeFile(file, "")
    return true
  } catch {
    return false
  }
}
export async function timestamp(mark: Mark) {
  const file = path(mark)
  if (!file) return null
  try {
    return (await stat(file)).mtimeMs
  } catch {
    return null
  }
}

// Use the server clock. A completed scan can be over a minute old while
// the worker validates a batch. Check the in-flight marker separately.
export function scanHealth(
  checked: number | null,
  checking: number | null,
  failed: number | null,
  uptimeSeconds: number,
  now: number
) {
  if (checking !== null && checking > Math.max(checked ?? 0, failed ?? 0))
    return now - checking > 300000 ? "delayed" : "checking"
  if (failed !== null && failed > (checked ?? 0)) return "failed"
  if (checked === null) return uptimeSeconds > 90 ? "unavailable" : "starting"
  return now - checked > 90000 ? "delayed" : "healthy"
}
