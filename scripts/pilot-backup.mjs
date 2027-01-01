// Windows-only storage for the small pilot archive. Protect the entire payload
// under the current Windows user. No plaintext temporary files or command arguments.
import { spawnSync } from "node:child_process"
import { join } from "node:path"
import { mkdir, readFile, writeFile } from "node:fs/promises"
import { gzipSync, gunzipSync } from "node:zlib"
import env from "@next/env"
import { capture, rehearse } from "./case-archive.mjs"

function windowsData(input, seal) {
  const method = seal ? "Protect" : "Unprotect"
  const command = `
    $ErrorActionPreference='Stop'
    Add-Type -AssemblyName System.Security
    $memory=[IO.MemoryStream]::new()
    [Console]::OpenStandardInput().CopyTo($memory)
    $result=[Security.Cryptography.ProtectedData]::${method}($memory.ToArray(),$null,[Security.Cryptography.DataProtectionScope]::CurrentUser)
    [Console]::OpenStandardOutput().Write($result,0,$result.Length)
  `
  const { SystemRoot } = process.env
  const run = spawnSync(
    join(SystemRoot, "System32", "WindowsPowerShell", "v1.0", "powershell.exe"),
    ["-NoProfile", "-NonInteractive", "-Command", command],
    {
      input,
      windowsHide: true,
      env: { SystemRoot },
      maxBuffer: 128 * 1024 * 1024,
      timeout: 60000,
    }
  )
  if (run.status !== 0 || !run.stdout?.length) throw Error()
  return run.stdout
}
let stage = "Windows user and arguments"
try {
  if (process.platform !== "win32") throw Error()
  const folder = join(process.env.LOCALAPPDATA, "Tarnfield", "Backups")
  const [action, file] = process.argv.slice(2)
  let name = file
  if (action === "create" && !file) {
    stage = "read-only source snapshot"
    env.loadEnvConfig(process.cwd(), false, { info() {}, error() {} })
    const { database, mode, readObject } =
      await import("../lib/server/workspace.ts")
    if (mode() !== "connected") throw Error()
    const archive = await capture(database(), readObject)
    stage = "Windows protection"
    const sealed = windowsData(gzipSync(JSON.stringify(archive)), true)
    name = "pilot-" + new Date().toISOString().replace(/[:.]/g, "-") + ".dpapi"
    stage = "exclusive archive write"
    await mkdir(folder, { recursive: true })
    await writeFile(join(folder, name), sealed, { flag: "wx" })
    console.log("Saved under LocalAppData/Tarnfield/Backups", name)
  } else if (action !== "verify" || !/^pilot-[0-9TZ-]+\.dpapi$/.test(name))
    throw Error()
  stage = "reopen protected copy"
  const raw = windowsData(await readFile(join(folder, name)), false)
  const archive = JSON.parse(
    gunzipSync(raw, { maxOutputLength: 160 * 1024 * 1024 })
  )
  stage = "isolated database and evidence restore"
  console.log("Verified offline", name, await rehearse(archive))
} catch {
  console.error("Archive stopped during", stage)
  process.exitCode = 1
}
