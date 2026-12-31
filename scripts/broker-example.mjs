import { briefVersion } from "../lib/agents/brief.ts"
import { prepareBrief } from "../lib/server/brief-agent.ts"
import { briefExample } from "./brief-example.mjs"

// Simulate the saved brief locally. Only Agent 3 is called by the live CLI.
export async function brokerExample(cedar) {
  const bundle = await briefExample(cedar)
  const { run, packet, docs, review } = bundle
  const prepared = prepareBrief(run, packet, docs, review)
  const sections = JSON.parse(prepared.message)
    .topics.filter((s) => s.required)
    .map(({ topic, sourceIds }) => ({ topic, sourceIds }))
  if (!cedar)
    sections.sort(
      (a, b) => Number(b.topic === "property") - Number(a.topic === "property")
    )
  const report = prepared.validate({
    sections,
    propertyComparison: cedar ? "equal" : "different",
    followUps: cedar
      ? ["verify_candidates"]
      : ["reconcile_property", "verify_candidates"],
  })
  return {
    ...bundle,
    brief: { version: briefVersion, runId: "synthetic-brief", report },
  }
}
