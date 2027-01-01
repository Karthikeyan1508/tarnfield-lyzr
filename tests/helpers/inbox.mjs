import { registerHooks } from "node:module"
import { readFile, readdir } from "node:fs/promises"
import { randomUUID } from "node:crypto"
import { guide } from "../../reference/appetite.ts"
import { brokerVersion } from "../../lib/agents/broker.ts"
import { db, objects } from "./drivers.mjs"

const hooks = registerHooks({
  resolve(name, context, next) {
    if (["@neondatabase/serverless", "@aws-sdk/client-s3"].includes(name))
      return {
        url: new URL("./drivers.mjs", import.meta.url).href,
        shortCircuit: true,
      }
    return next(name, context)
  },
})
const { persist, listInbox, download } =
  await import("../../lib/server/workspace.ts")
hooks.deregister()
const { brokerExample } = await import("../../scripts/broker-example.mjs")
const { prepareBroker } = await import("../../lib/server/broker-agent.ts")

export { db, objects, listInbox, download }
export const staff = {
  id: randomUUID(),
  name: "Test assistant",
  role: "assistant",
}
export const demo = (path) =>
  readFile(new URL("../../public/demo/" + path, import.meta.url))
export async function seed(savedSteps = 3, brokerDomain) {
  await db.exec(
    await readFile(new URL("../../db/001_intake.sql", import.meta.url), "utf8")
  )
  await db.query(
    "insert into tarnfield.staff(id,name,role,access_hash) values($1,$2,$3,repeat('a',64))",
    [staff.id, staff.name, staff.role]
  )
  await db.query(
    "insert into tarnfield.guide_versions(version,rules) values($1,$2)",
    [guide.version, JSON.stringify(guide)]
  )
  const cases = []
  for (const cedar of [false, true]) {
    const folder = cedar ? "submissions/TF-1043/" : "intake/"
    const names = await readdir(
      new URL("../../public/demo/" + folder, import.meta.url)
    )
    const files = await Promise.all(
      names.sort().map(async (name) => {
        const data = await demo(folder + name)
        return new File(
          [
            brokerDomain && name === "email.txt"
              ? data.toString().replace("@summit.example", "@" + brokerDomain)
              : data,
          ],
          name
        )
      })
    )
    const { remote } = await persist(files, "", staff)
    if (!savedSteps) {
      cases.push({ reviewId: remote.reviewId })
      continue
    }
    const { run, brief, packet, docs, review } = await brokerExample(cedar)
    run.runId = randomUUID()
    brief.runId = randomUUID()
    brief.report.documentRunId = run.runId
    const input = prepareBroker(run, brief, packet, docs, review)
    const report = input.validate(
      cedar
        ? { outcome: "no_draft", subject: "", requests: [] }
        : {
            outcome: "draft",
            subject: "Property value confirmation",
            requests: JSON.parse(input.message).evidence.map((e) => ({
              topic: e.topic,
              sentence: e.alternatives[0],
              sourceIds: e.sourceIds,
            })),
          }
    )
    const broker = { version: brokerVersion, runId: randomUUID(), report }
    for (const [kind, item] of Object.entries({
      document: run,
      brief,
      broker,
    }).slice(0, savedSteps))
      await db.query(
        "insert into tarnfield.audit_events(review_id,actor_id,event,detail) values($1,$2,$3,$4)",
        [
          remote.reviewId,
          staff.id,
          kind + "_agent_completed",
          JSON.stringify({
            ...item,
            actor: staff.name,
            model: "Synthetic fixture",
          }),
        ]
      )
    cases.push({
      reviewId: remote.reviewId,
      runId: broker.runId,
      subject: report.draft?.subject ?? "",
      body: report.draft?.body ?? "",
    })
  }
  return cases
}
