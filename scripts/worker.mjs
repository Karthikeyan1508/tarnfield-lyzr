import { setTimeout as sleep } from "node:timers/promises"
import { touch, timestamp } from "../lib/server/worker-signal.ts"
import env from "@next/env"
import { automationEnabled } from "../lib/server/superflow-runs.ts"
import { workerBatch } from "../lib/server/workflow-worker.ts"
import { mode } from "../lib/server/workspace.ts"

const once = process.argv.includes("--once")
env.loadEnvConfig(process.cwd(), process.env.NODE_ENV !== "production", {
  info() {},
  error() {},
})
if (mode() !== "connected" || !automationEnabled()) {
  console.error(
    "Worker needs shared storage, Neon, the three agents and enabled SuperFlow automation."
  )
  process.exitCode = 1
} else {
  const stop = new AbortController()
  process.once("SIGINT", () => stop.abort())
  process.once("SIGTERM", () => stop.abort())
  process.on("disconnect", () => stop.abort())
  let wait = 2000
  console.log("Workflow worker ready")
  while (!stop.signal.aborted) {
    const wake = await timestamp("wake")
    await touch("checking")
    try {
      const count = await workerBatch()
      await touch("checked")
      if (once || count) console.log("Workflow candidates checked", count)
      wait = count ? 2000 : Math.min(wait * 2, 60000)
    } catch {
      await touch("failed")
      console.error(
        "Worker check failed. Inspect the workflow dashboard and server configuration."
      )
      if (once) process.exitCode = 1
      wait = Math.min(Math.max(wait * 2, 10000), 120000)
    }
    if (once) break
    // Check only the local wake signal between scheduled database reads.
    const until = Date.now() + wait
    while (!stop.signal.aborted && Date.now() < until) {
      if ((await timestamp("wake")) !== wake) break
      await sleep(
        Math.min(
          process.env.TARNFIELD_LOCAL_WORKER ? 1000 : wait,
          until - Date.now()
        ),
        undefined,
        { signal: stop.signal }
      ).catch((e) => {
        if (e.name !== "AbortError") throw e
      })
    }
  }
}
