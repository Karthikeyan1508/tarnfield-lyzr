import { readFile, readdir, writeFile } from "node:fs/promises"
import { fileURLToPath } from "node:url"
import { z } from "zod"
import { outputSchema } from "../lib/agents/document.ts"
import { readPacket } from "../lib/intake/reader.ts"
import { readSources, agentMessage } from "../lib/server/sources.ts"
import {
  runDocumentAgent,
  lyzrConfig,
  AgentError,
} from "../lib/server/document-agent.ts"
import nextEnv from "@next/env"
import assert from "node:assert/strict"
import { randomUUID } from "node:crypto"

const root = new URL("../", import.meta.url)
const kit = new URL("studio/document-intelligence/", root)
async function packet(folder) {
  const dir = new URL("public/demo/" + folder + "/", root)
  const files = await Promise.all(
    (await readdir(dir))
      .sort()
      .map(async (f) => new File([await readFile(new URL(f, dir))], f))
  )
  return { packet: await readPacket(files), docs: await readSources(files) }
}

async function main() {
  const { docs, packet: parsed } = await packet("intake")
  if (process.argv.includes("--export")) {
    const schema = z.toJSONSchema(outputSchema)
    delete schema.$schema
    // Studio expects a named format. Only its inner schema describes the reply.
    const format = {
      name: "tarnfield_document_intelligence",
      strict: true,
      schema,
    }
    await writeFile(
      new URL("schema.json", kit),
      JSON.stringify(format, null, 2) + "\n"
    )
    await writeFile(new URL("birchway.json", kit), agentMessage(docs) + "\n")
    await writeFile(
      new URL("cedar.json", kit),
      agentMessage((await packet("submissions/TF-1043")).docs) + "\n"
    )
    console.log("Exported Studio schema and two synthetic test messages.")
    return
  }
  if (!process.argv.includes("--live")) throw Error("Use --export or --live.")
  nextEnv.loadEnvConfig(fileURLToPath(root))
  const config = lyzrConfig()
  if (!config) {
    console.error(
      "Setup needed: configure LYZR_API_KEY and LYZR_DOCUMENT_AGENT_ID in .env.local. No request sent."
    )
    process.exitCode = 2
    return
  }
  const runId = randomUUID()
  const report = await runDocumentAgent(docs, parsed, runId, config)
  assert.equal(report.documents.length, 4)
  for (const field of [
    "application_tiv_usd",
    "schedule_tiv_usd",
    "claims_count",
    "loss_issued",
  ]) {
    const reading = report.facts.find(
      (item) => item.field === field && item.match
    )
    if (!reading) throw new AgentError("missing or mismatched " + field)
    console.log("PASS", field, reading.verbatim, reading.location)
  }
  if (!report.concerns.some((c) => c.reason === "conflicting"))
    throw new AgentError("conflicting totals not flagged by agent")
  console.log(
    "PASS live Lyzr document read · " +
      runId +
      " · " +
      report.facts.length +
      " cited facts. No database writes."
  )
}
main().catch((e) => {
  console.error(
    "Check failed:",
    e instanceof AgentError ? e.code : "invalid test input or agent output"
  )
  process.exitCode = 1
})
