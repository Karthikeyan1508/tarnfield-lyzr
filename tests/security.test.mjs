import test from "node:test"
import assert from "node:assert/strict"
import { createServer } from "node:net"
import { once } from "node:events"
import {
  createBudget,
  scanUpload,
  securitySnapshot,
  retryAfter,
} from "../lib/server/security.ts"

test("fixed windows bound burst traffic and separate staff and operations", () => {
  const budget = createBudget()
  assert.equal(budget("a", 1, 0), 0)
  assert.equal(budget("a", 1, 1), 60)
  assert.equal(budget("b", 1, 3), 0)
  assert.equal(budget("a", 1, 59999), 1)
  assert.equal(budget("a", 1, 60000), 0)
  for (let i = 0; i < 12; i++) assert.equal(retryAfter("superflow-run", "a"), 0)
  assert(retryAfter("broker-draft", "a") > 0)
  assert.equal(retryAfter("superflow-run", "b"), 0)
  assert.equal(retryAfter("superflow-status", "a"), 0)
  assert.equal(retryAfter("decision", "a"), 0)
  assert.equal(retryAfter("import", "a"), 0)
  assert.equal(securitySnapshot().limited, 1)
})

test("loopback scanner accepts only complete clean results and fails closed on outages", async () => {
  const original = process.env.TARNFIELD_CLAMD_PORT
  const bytes = Buffer.alloc(145000, 65)
  let response = "stream: OK\0"
  let scans = 0
  const mock = createServer((socket) => {
    let packet = Buffer.alloc(0)
    socket.on("data", (chunk) => {
      packet = Buffer.concat([packet, chunk])
      let pos = 10
      const parts = []
      while (pos + 4 <= packet.length) {
        const size = packet.readUInt32BE(pos)
        pos += 4
        if (!size) {
          assert.equal(packet.subarray(0, 10).toString(), "zINSTREAM\0")
          assert.deepEqual(Buffer.concat(parts), bytes)
          scans++
          socket.end(response)
          return
        }
        if (pos + size > packet.length) return
        parts.push(packet.subarray(pos, pos + size))
        pos += size
      }
    })
  })
  const file = new File([bytes], "synthetic.pdf")
  try {
    mock.listen(0, "127.0.0.1")
    await once(mock, "listening")
    process.env.TARNFIELD_CLAMD_PORT = String(mock.address().port)
    await scanUpload(file)
    for (response of [
      "stream: Synthetic test FOUND\0",
      "size ERROR\0",
      "stream: OK",
      "",
    ]) {
      await assert.rejects(scanUpload(file), /scanner/)
    }
    assert.equal(scans, 5)
    mock.close()
    await once(mock, "close")
    await assert.rejects(scanUpload(file), /scanner/)
    process.env.TARNFIELD_CLAMD_PORT = "invalid"
    await assert.rejects(scanUpload(file), /scanner/)
    assert.equal(securitySnapshot().scanBlocks, 6)
    assert.equal(securitySnapshot().cleanScans, 1)
  } finally {
    if (mock.listening) mock.close()
    if (original === undefined) delete process.env.TARNFIELD_CLAMD_PORT
    else process.env.TARNFIELD_CLAMD_PORT = original
  }
})
