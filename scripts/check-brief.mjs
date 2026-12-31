import { writeFile } from "node:fs/promises"
import { randomUUID } from "node:crypto"
import { fileURLToPath } from "node:url"
import { z } from "zod"
import nextEnv from "@next/env"
import { briefExample } from "./brief-example.mjs"
import { briefSchema } from "../lib/agents/brief.ts"
import { briefConfig, prepareBrief } from "../lib/server/brief-agent.ts"
import { infer, AgentError } from "../lib/server/lyzr.ts"

import { brokerSchema } from "../lib/agents/broker.ts"
import { brokerConfig, prepareBroker } from "../lib/server/broker-agent.ts"
import { brokerExample } from "./broker-example.mjs"

const broker = process.argv.includes("--broker")
const agent = broker ? "Broker" : "Brief"
const kit = new URL(
  broker ? "../studio/broker-correspondence/" : "../studio/underwriting-brief/",
  import.meta.url
)
const save = (file, data) =>
  writeFile(new URL(file + ".json", kit), data + "\n")
async function main() {
  const exporting = process.argv.includes("--export")
  if (exporting) {
    const schema = z.toJSONSchema(broker ? brokerSchema : briefSchema)
    delete schema.$schema
    await save(
      "schema",
      JSON.stringify(
        {
          name: broker
            ? "tarnfield_broker_correspondence"
            : "tarnfield_underwriting_brief",
          strict: true,
          schema,
        },
        null,
        2
      )
    )
  } else {
    if (!process.argv.includes("--live")) throw Error()
    nextEnv.loadEnvConfig(fileURLToPath(new URL("../", import.meta.url)))
  }
  for (const cedar of exporting
    ? [false, true]
    : [process.argv.includes("--cedar")]) {
    const name = cedar ? "cedar" : "birchway"
    if (broker) {
      const { run, brief, packet, docs, review } = await brokerExample(cedar)
      const input = prepareBroker(run, brief, packet, docs, review)
      if (exporting) {
        await save(name, input.message)
        console.log("Exported synthetic " + name + " broker message.")
        continue
      }
      const config = brokerConfig()
      if (!config) throw new AgentError("not_configured")
      const report = input.validate(
        await infer(input.message, randomUUID(), config)
      )
      if (
        cedar
          ? report.draft !== null || report.citations.length !== 0
          : !report.draft?.body.includes("$8,400,000") ||
            !report.draft.body.includes("$10,800,000") ||
            report.citations[1]?.location !== "Locations!F10"
      )
        throw Error()
      console.log(
        "PASS",
        name,
        report.draft?.subject ?? "No broker draft",
        report.citations.map((f) => f.sourceId).join(", "),
        "· No database writes or delivery."
      )
      continue
    }
    const { run, packet, docs, review } = await briefExample(cedar)
    const input = prepareBrief(run, packet, docs, review)
    if (exporting) {
      await save(name, input.message)
      console.log("Exported synthetic " + name + " brief message.")
      continue
    }
    const config = briefConfig()
    if (!config) throw new AgentError("not_configured")
    const report = input.validate(
      await infer(input.message, randomUUID(), config)
    )
    if (
      report.finding !== (cedar ? "STANDARD_REVIEW" : "HOLD") ||
      report.followUps.length !== (cedar ? 1 : 2)
    )
      throw Error()
    for (const section of report.sections)
      console.log(
        "PASS",
        name,
        section.topic,
        section.citations.map((c) => c.sourceId).join(", ")
      )
    console.log(
      "PASS",
      report.finding,
      report.followUps.map((f) => f.action).join(", "),
      "· No database writes."
    )
  }
}
main().catch((e) => {
  console.error(
    agent + " check failed",
    e instanceof AgentError ? e.code : "invalid synthetic response"
  )
  process.exitCode = 1
})
