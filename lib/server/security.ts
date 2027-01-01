import { createConnection } from "node:net"

// In-process pilot limits. A single sign-in budget bounds anonymous traffic
// without accepting user-controlled forwarding headers as proof of identity.
export function createBudget() {
  const buckets = new Map<string, { expires: number; count: number }>()
  return (key: string, limit: number, now = Date.now()) => {
    let bucket = buckets.get(key)
    if (!bucket || now >= bucket.expires) {
      for (const [name, other] of buckets)
        if (other.expires <= now) buckets.delete(name)
      bucket = { expires: now + 60000, count: 0 }
      buckets.set(key, bucket)
    }
    if (bucket.count >= limit)
      return Math.max(1, Math.ceil((bucket.expires - now) / 1000))
    bucket.count++
    return 0
  }
}
const take = createBudget()
const events = { rejectedLogins: 0, limited: 0, scanBlocks: 0, cleanScans: 0 }
export function rejectedLogin() {
  events.rejectedLogins++
}
export function retryAfter(op: string | null, staffId?: string) {
  let seconds = 0
  if (op === "login") seconds = take("login", 60)
  else if (staffId) {
    if (
      [
        "gmail-sync",
        "gmail-read",
        "gmail-send",
        "mail-inspect",
        "mail-receive",
        "mail-preview",
        "mail-save",
        "correction-preview",
        "correction-save",
        "import",
      ].includes(op ?? "")
    )
      seconds = take("files:" + staffId, 30)
    if (
      [
        "superflow-run",
        "superflow-recover",
        "document-read",
        "brief-create",
        "broker-draft",
      ].includes(op ?? "")
    )
      seconds = take("ai:" + staffId, 12)
  }
  if (seconds) events.limited++
  return seconds
}
export function securitySnapshot() {
  return { ...events, scanning: Boolean(process.env.TARNFIELD_CLAMD_PORT) }
}

export class ScanFailure extends Error {}
const unavailable =
  "The file scanner could not verify the upload. Try again when scanning is available."
function check(bytes: Uint8Array, port: number) {
  return new Promise<void>((resolve, reject) => {
    const socket = createConnection({ host: "127.0.0.1", port })
    let reply = "",
      done = false
    const timer = setTimeout(() => finish(unavailable), 15000)
    function finish(error?: string) {
      if (done) return
      done = true
      clearTimeout(timer)
      socket.destroy()
      if (error) reject(new ScanFailure(error))
      else resolve()
    }
    socket.once("error", () => finish(unavailable))
    socket.once("close", () => finish(unavailable))
    socket.on("data", (part) => {
      reply += part.toString("utf8")
      if (reply.length > 2048) return finish(unavailable)
      if (!reply.includes("\0")) return
      if (reply === "stream: OK\0") return finish()
      finish(
        reply.endsWith(" FOUND\0")
          ? "File blocked by the scanner. Do not open it. Contact an administrator."
          : unavailable
      )
    })
    socket.once("connect", () => {
      socket.write("zINSTREAM\0")
      for (let offset = 0; offset < bytes.length; offset += 65536) {
        const chunk = bytes.subarray(offset, offset + 65536)
        const length = Buffer.alloc(4)
        length.writeUInt32BE(chunk.byteLength)
        socket.write(length)
        socket.write(chunk)
      }
      socket.write(Buffer.alloc(4))
    })
  })
}

export async function scanUpload(file: File) {
  const value = process.env.TARNFIELD_CLAMD_PORT
  if (value === undefined || value === "") return
  try {
    if (
      !/^[1-9]\d{0,4}$/.test(value) ||
      Number(value) > 65535 ||
      file.size > 22 * 1024 * 1024
    )
      throw new ScanFailure(unavailable)
    await check(new Uint8Array(await file.arrayBuffer()), Number(value))
    events.cleanScans++
  } catch (error) {
    events.scanBlocks++
    if (error instanceof ScanFailure) throw error
    throw new ScanFailure(unavailable)
  }
}
