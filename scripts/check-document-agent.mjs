import { readFile, readdir, writeFile } from "node:fs/promises"
import { fileURLToPath } from "node:url"
import { z } from "zod"
import { labels, outputSchema } from "../lib/agents/document.ts"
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
  if (process.argv.includes("--export")) {
    const { docs } = await packet("intake")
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
      "Setup needed: configure LYZR_API_KEY and LYZR_DOCUMENT_AGENT_ID in .env or .env.local. No request sent."
    )
    process.exitCode = 2
    return
  }
  const cedar = process.argv.includes("--cedar")
  const { docs, packet: parsed } = await packet(
    cedar ? "submissions/TF-1043" : "intake"
  )
  const runId = randomUUID()
  const report = await runDocumentAgent(docs, parsed, runId, config)
  assert.equal(report.documents.length, 4)
  const totals = ["application_tiv_usd", "schedule_tiv_usd"]
  const conflicts = new Set(
    report.concerns
      .filter((c) => c.reason === "conflicting")
      .map((c) => c.sourceId)
  )
  const fields = Object.keys(labels)
  const sources = docs.flatMap((d) => d.sources)
  assert.equal(report.facts.length, fields.length)
  assert.ok(report.documents.every((d) => !d.check))
  for (const field of fields) {
    const reading = report.facts.find((item) => item.field === field)
    const source = sources.find((s) => s.field === field)
    if (!reading || !source || reading.sourceId !== source.id)
      throw new AgentError("missing or misplaced citation for " + field)
    if (field === "total_incurred_usd") {
      if (reading.match || reading.verbatim !== (cedar ? "$0" : "$18,000"))
        throw new AgentError("incorrect incurred loss candidate")
    } else if (!reading.match) throw new AgentError("mismatched " + field)
    if (!cedar && totals.includes(field) && !conflicts.has(reading.sourceId))
      throw new AgentError("missing conflict flag for " + field)
    console.log("PASS", field, reading.sourceId, reading.location)
  }
  if (conflicts.size !== (cedar ? 0 : 2))
    throw new AgentError("unexpected conflict citations")
  console.log(
    cedar ? "PASS Cedar has no conflicts" : "PASS both Birchway totals flagged"
  )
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
