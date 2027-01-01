// Launch the worker alongside Next on a configured local installation.
// For a separately supervised worker set TARNFIELD_EXTERNAL_WORKER=1.
import { fork, spawn } from "node:child_process"
import { createRequire } from "node:module"
import nextEnv from "@next/env"

const [command, ...args] = process.argv.slice(2)
const webEnv = { ...process.env }
nextEnv.loadEnvConfig(process.cwd(), command === "dev", {
  info() {},
  error() {},
})
const local =
  process.env.TARNFIELD_SUPERFLOW_AUTO === "1" &&
  process.env.TARNFIELD_EXTERNAL_WORKER !== "1"
// A restarted container can reuse the PID and a prior cache directory.
const workerId = String(Date.now()) + String(process.pid)
if (local) webEnv.TARNFIELD_LOCAL_WORKER = workerId
const web = spawn(
  process.execPath,
  [
    createRequire(import.meta.url).resolve("next/dist/bin/next"),
    command,
    ...args,
  ],
  { stdio: "inherit", windowsHide: true, env: webEnv }
)
let child,
  timer,
  closing = false
function launch() {
  if (closing) return
  child = fork(new URL("./worker.mjs", import.meta.url), [], {
    execArgv: ["--use-env-proxy"],
    windowsHide: true,
    env: {
      ...process.env,
      TARNFIELD_LOCAL_WORKER: workerId,
      NODE_ENV: command === "dev" ? "development" : "production",
    },
  })
  child.once("exit", () => {
    if (closing) return
    console.error("Worker stopped. Restarting in 30 seconds.")
    timer = setTimeout(launch, 30000)
  })
}
function stop() {
  closing = true
  clearTimeout(timer)
  if (child?.connected) child.disconnect()
}
web.once("exit", (code) => {
  stop()
  process.exitCode = code ?? 0
})
for (const event of ["SIGINT", "SIGTERM"])
  process.once(event, () => {
    stop()
    web.kill(event)
  })
if (local) launch()
if (process.connected)
  process.once("disconnect", () => {
    stop()
    web.kill("SIGTERM")
  })
