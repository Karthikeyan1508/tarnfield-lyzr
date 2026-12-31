import nextEnv from "@next/env"
import { briefExample } from "./brief-example.mjs"
import { flowConfig, executeFlow } from "../lib/server/superflow.ts"
import { prepareFlow } from "../lib/server/superflow-plan.ts"
import { AgentError } from "../lib/server/lyzr.ts"
import assert from "node:assert/strict"
nextEnv.loadEnvConfig(process.cwd(), true, { info() {}, error() {} })
const config = flowConfig()
if (!config)
  throw Error("Configure the three agents and LYZR_SUPERFLOW_ID first.")
const cedar = process.argv.includes("--cedar")
try {
  const { packet, docs, review } = await briefExample(cedar)
  const plan = prepareFlow(packet, docs, review)
  const { reports } = await executeFlow(config, plan)
  assert.equal(reports.document.facts.length, 13)
  assert.equal(reports.brief.documentRunId, plan.ids.document)
  assert.equal(reports.broker.briefRunId, plan.ids.brief)
  assert.equal(reports.broker.documentRunId, plan.ids.document)
  if (cedar) {
    assert.equal(reports.broker.draft, null)
    assert.equal(reports.broker.citations.length, 0)
    assert.equal(packet.claimCount, 0)
  } else {
    assert.deepEqual(
      reports.broker.citations.map((f) => f.sourceId),
      ["D1.12", "D4.S1.F10"]
    )
    for (const amount of ["$8,400,000", "$10,800,000"])
      assert.ok(reports.broker.draft.body.includes(amount))
  }
  console.log(
    "PASS",
    cedar ? "Cedar" : "Birchway",
    "· 13 cited facts ·",
    reports.brief.sections.length,
    "brief sections ·",
    cedar ? "no broker draft" : "unsent draft with both original totals"
  )
} catch (e) {
  console.error(
    "SuperFlow check failed",
    e instanceof AgentError ? e.code : e.name
  )
  process.exitCode = 1
}
