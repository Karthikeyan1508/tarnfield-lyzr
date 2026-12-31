import { readFile, readdir } from "node:fs/promises"
import { version } from "../lib/agents/document.ts"
import { verifyOutput } from "../lib/server/document-agent.ts"
import { readSources, citedValue } from "../lib/server/sources.ts"
import { readPacket } from "../lib/intake/reader.ts"
import { assess } from "../lib/submissions.ts"

// Reconstruct a synthetic first read for CLI and offline tests. Shared inbox
// requests always require the real saved document run for their review.
export async function briefExample(cedar) {
  const folder = cedar ? "submissions/TF-1043" : "intake"
  const dir = new URL("../public/demo/" + folder + "/", import.meta.url)
  const files = await Promise.all(
    (await readdir(dir))
      .sort()
      .map(async (name) => new File([await readFile(new URL(name, dir))], name))
  )
  const packet = await readPacket(files)
  const docs = await readSources(files)
  const facts = docs.flatMap((d) =>
    d.sources
      .filter((s) => s.field)
      .map((s) => ({ field: s.field, sourceId: s.id, verbatim: citedValue(s) }))
  )
  const report = verifyOutput(
    {
      documents: docs.map((d) => ({
        id: d.id,
        kind: packet.attachments.find((a) => a.filename === d.filename).kind,
      })),
      facts,
      concerns: cedar
        ? []
        : ["D1.12", "D4.S1.F10"].map((sourceId) => ({
            sourceId,
            reason: "conflicting",
          })),
    },
    docs,
    packet
  )
  const run = { version, runId: "synthetic", report }
  return { run, packet, docs, review: assess(packet).result }
}
