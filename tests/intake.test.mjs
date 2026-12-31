import test from "node:test"
import assert from "node:assert/strict"
import { readdirSync, readFileSync } from "node:fs"
import { readPacket } from "../lib/intake/reader.ts"
import { checkSelection, newRecord } from "../lib/intake/model.ts"
import { assess, prepareImport, samples, prepare } from "../lib/submissions.ts"

function packetFiles(folder = "intake") {
  const root = new URL("../public/demo/" + folder + "/", import.meta.url)
  return readdirSync(root).map(
    (name) => new File([readFileSync(new URL(name, root))], name)
  )
}

test("read a new packet from its contents, regardless of names or order", async () => {
  const renamed = packetFiles()
    .reverse()
    .map(
      (file, i) =>
        new File([file], "doc-" + i + "." + file.name.split(".").pop())
    )
  const packet = await readPacket(renamed)
  assert.equal(packet.name, "Birchway Office Supply")
  assert.equal(packet.sender, "Mira Davis <mira@summit.example>")
  assert.equal(packet.applicationUSD, 8_400_000)
  assert.equal(packet.scheduleUSD, 10_800_000)
  assert.equal(packet.scheduleSource, "Locations!D7:E9")
  assert.equal(packet.glUSD, 1_500_000)
  assert.equal(packet.claimCount, 1)
  assert.equal(packet.effectiveDate, "01 Apr 2027")
  const row = prepareImport(newRecord(packet, renamed, []))
  assert.equal(row.held, true)
  assert.deepEqual(row.result.issues, ["VALUE_CONFLICT"])
  assert.equal(
    row.files.find((d) => d.kind === "schedule").file.name,
    "doc-0.xlsx"
  )
  assert.ok(!("decision" in row.result))
})

for (const sample of samples)
  test("independent document extraction matches " + sample.id, async () => {
    const packet = await readPacket(packetFiles("submissions/" + sample.id))
    const expected = prepare(sample)
    for (const key of [
      "name",
      "industry",
      "glUSD",
      "revenueUSD",
      "applicationUSD",
      "scheduleUSD",
      "claimCount",
    ])
      assert.equal(packet[key], expected[key], key)
    assert.deepEqual(assess(packet).result, expected.result)
  })

test("misleading extensions and invalid files are rejected", async () => {
  for (const name of ["fake.pdf", "malformed.xlsx", "unsupported.docx"]) {
    await assert.rejects(readPacket([new File(["not readable"], name)]))
  }
  assert.match(checkSelection([new File([], "data.txt")]), /empty/)
  assert.match(
    checkSelection([new File([new Uint8Array(5242881)], "large.pdf")]),
    /exceeds/
  )
  assert.match(checkSelection([...packetFiles(), ...packetFiles()]), /six/)
  assert.match(
    checkSelection(packetFiles().map((f) => new File([f], "same.pdf"))),
    /already included/
  )
})

test("different applicants cannot be combined", async () => {
  const files = packetFiles().filter((file) => file.name !== "schedule.xlsx")
  const schedule = packetFiles("submissions/TF-1042").find(
    (file) => file.name === "schedule.xlsx"
  )
  await assert.rejects(readPacket([...files, schedule]), /do not match/)
})

test("a missing loss report does not count as a report of zero losses", async () => {
  const files = packetFiles("submissions/TF-1043")
  const before = await readPacket(
    files.filter((f) => f.name !== "loss-runs.pdf")
  )
  assert.deepEqual(assess(before).result.issues, ["MISSING_LOSS_RUNS"])
  assert.equal(before.claimCount, null)
  const complete = await readPacket(files)
  assert.equal(complete.claimCount, 0)
  assert.equal(assess(complete).held, false)
})

test("missing application and schedule trigger a hold", async () => {
  const note = packetFiles().filter((f) => f.name === "email.txt")
  const unknown = await readPacket(note)
  assert.equal(unknown.coverage, null)
  assert.equal(assess(unknown).held, true)
  const incomplete = await readPacket(
    packetFiles().filter((f) => f.name !== "schedule.xlsx")
  )
  assert.ok(
    assess(incomplete).result.issues.includes("MISSING_PROPERTY_EVIDENCE")
  )
})

test("suppress duplicate content within one packet and across new submissions", async () => {
  const files = packetFiles()
  const duplicate = new File([files[0]], "renamed.pdf")
  await assert.rejects(readPacket([...files, duplicate]), /Duplicate contents/)
  const row = newRecord(await readPacket(files), files, [])
  const changedOrder = await readPacket(files.toReversed())
  assert.throws(
    () => newRecord(changedOrder, files, [row]),
    /already in your inbox/
  )
})
