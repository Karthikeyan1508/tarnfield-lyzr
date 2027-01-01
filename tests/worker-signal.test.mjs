import { test } from "node:test"
import assert from "node:assert/strict"
import { scanHealth } from "../lib/server/worker-signal.ts"

test("a new worker has a startup grace period and idle checks expire", () => {
  const now = 1000000
  assert.equal(scanHealth(null, null, null, 5, now), "starting")
  assert.equal(scanHealth(null, null, null, 91, now), "unavailable")
  assert.equal(scanHealth(now - 60000, now - 60100, null, 120, now), "healthy")
  assert.equal(scanHealth(now - 91000, now - 91100, null, 120, now), "delayed")
})

test("in-flight scans get a full reservation window and successful scans clear failures", () => {
  const now = 1000000
  assert.equal(scanHealth(null, now - 140000, null, 140, now), "checking")
  assert.equal(
    scanHealth(now - 310000, now - 301000, null, 400, now),
    "delayed"
  )
  assert.equal(
    scanHealth(now - 100000, now - 3000, now - 1000, 200, now),
    "failed"
  )
  assert.equal(scanHealth(null, now - 500, now - 1000, 200, now), "checking")
  assert.equal(scanHealth(now, now - 500, now - 1000, 200, now), "healthy")
})
