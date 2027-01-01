import { mkdir, stat, writeFile } from "node:fs/promises"
import { join } from "node:path"

// Empty, local timestamp files only. Losing the cache delays a scan but
// cannot lose a submission. The durable requests remain in Neon.
const dir = join(process.cwd(), ".next", "cache", "tarnfield")
type Mark = "wake" | "checked"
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
