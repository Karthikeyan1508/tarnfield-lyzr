import { extractText } from "unpdf"
import readExcelFile from "read-excel-file/universal-single-thread"
import { unzipSync } from "fflate"
import { checkSelection, type Attachment, type Packet } from "./model.ts"

class IntakeError extends Error {}

export function parseDate(value: string) {
  const match = value.match(/^(\d{1,2}) ([A-Z][a-z]{2}) (\d{4})$/)
  if (!match) return ""
  const month =
    "Jan Feb Mar Apr May Jun Jul Aug Sep Oct Nov Dec"
      .split(" ")
      .indexOf(match[2]) + 1
  const iso = [
    match[3],
    String(month).padStart(2, "0"),
    match[1].padStart(2, "0"),
  ].join("-")
  const date = new Date(iso + "T00:00:00Z")
  return Number.isFinite(date.getTime()) &&
    date.toISOString().slice(0, 10) === iso
    ? iso
    : ""
}
export function amount(text: string) {
  if (!/^\$?(?:\d+|\d{1,3}(?:,\d{3})+)(?:\.00)?$/.test(text)) return null
  const n = Number(text.replace(/[$,]/g, ""))
  return Number.isSafeInteger(n) && n >= 0 ? n : null
}

function coverage(text: string): Packet["coverage"] {
  switch (text.toLowerCase()) {
    case "commercial property and general liability":
      return "both"
    case "commercial property only":
    case "commercial property":
      return "property"
    case "general liability":
    case "general liability only":
      return "gl"
    default:
      return null
  }
}

export async function readWorkbook(bytes: Uint8Array) {
  // Inspect the archive directory before expanding the workbook.
  let expanded = 0,
    count = 0
  unzipSync(bytes, {
    filter: (entry) => {
      expanded += entry.originalSize
      if (++count > 200 || expanded > 20 * 1024 * 1024)
        throw new IntakeError("The workbook is too large to expand.")
      if (entry.name.endsWith("vbaProject.bin"))
        throw new IntakeError("Remove macros before importing a workbook.")
      return false
    },
  })
  return readExcelFile(bytes)
}

async function readSchedule(bytes: Uint8Array) {
  const sheets = await readWorkbook(bytes)
  const sheet = sheets.find((s) => s.sheet === "Locations")
  if (!sheet) return
  const data = sheet.data
  const header = data.findIndex(
    (row) =>
      row[1] === "Location" && row[3] === "Buildings" && row[4] === "Contents"
  )
  const end = data.findIndex((row) => row[1] === "Total property value")
  if (header < 1 || end <= header + 1) return
  const rows = data.slice(header + 1, end)
  let sum = 0
  const issues: string[] = []
  for (const [index, row] of rows.entries()) {
    const building = amount(String(row[3])),
      contents = amount(String(row[4]))
    if (
      !row[1] ||
      building === null ||
      contents === null ||
      !Number.isSafeInteger(sum + building + contents)
    )
      throw new IntakeError(
        "Check the location and building and contents amounts on row " +
          (header + index + 2) +
          "."
      )
    sum += building + contents
    if (row[5] !== null && amount(String(row[5])) !== building + contents)
      issues.push(
        "Schedule row " + (header + index + 2) + " has a conflicting total."
      )
  }
  const printed = data[end][5]
  if (printed !== null && amount(String(printed)) !== sum)
    issues.push("The workbook total differs from the sum of the locations.")
  if (sheets.length > 1)
    issues.push("Check the additional worksheets manually.")
  return {
    name: String(data[header - 1][1] ?? ""),
    reference: String(data[header - 1][2] ?? ""),
    value: sum,
    source: "Locations!D" + (header + 2) + ":E" + end,
    issues,
    states: rows.map(
      (row) => String(row[1]).match(/,\s*([A-Z]{2})$/)?.[1] ?? ""
    ),
    locations: rows.length,
  }
}

export async function readPacket(
  files: File[],
  expectedApplicant?: string
): Promise<Packet> {
  const problem = checkSelection(files)
  if (problem) throw new IntakeError(problem)
  const packet: Packet = {
    name: "",
    industry: "",
    sender: "",
    effectiveDate: "",
    coverage: null,
    applicationUSD: null,
    scheduleUSD: null,
    scheduleSource: "",
    glUSD: null,
    revenueUSD: null,
    states: [],
    construction: "",
    lossPeriod: null,
    claimCount: null,
    reference: "",
    attachments: [],
    issues: [],
    fingerprint: "",
  }
  const hashes = new Set<string>()
  const names = new Set<string>()
  const refs = new Set<string>()
  let expectedLocations: number | null = null
  let siteCount = 0
  let lossCoverage: Packet["coverage"] = null
  function identify(name: string, ref: string) {
    if (name.trim()) names.add(name.trim().replace(/\s+/g, " ").toLowerCase())
    if (ref.trim()) refs.add(ref.trim().toUpperCase())
  }

  for (const file of files) {
    const bytes = new Uint8Array(await file.arrayBuffer())
    const hash = Array.from(
      new Uint8Array(await crypto.subtle.digest("SHA-256", bytes)),
      (b) => b.toString(16).padStart(2, "0")
    ).join("")
    if (hashes.has(hash))
      throw new IntakeError(
        "Duplicate contents in " + file.name + ". Keep one copy."
      )
    hashes.add(hash)
    const add = (kind: Attachment["kind"], title: string, source: string) => {
      if (kind !== "other" && packet.attachments.some((a) => a.kind === kind))
        throw new IntakeError(
          "Multiple files for " +
            title.toLowerCase() +
            ". Choose one current version."
        )
      packet.attachments.push({
        hash,
        kind,
        title,
        source,
        filename: file.name,
      })
    }
    try {
      if (/\.xlsx$/i.test(file.name)) {
        const schedule = await readSchedule(bytes)
        if (!schedule) {
          add("other", "Workbook", "Check the worksheet layout")
          packet.issues.push(
            "No supported Locations table in " + file.name + "."
          )
          continue
        }
        add("schedule", "Schedule of values", schedule.source)
        identify(schedule.name, schedule.reference)
        if (!schedule.name)
          packet.issues.push("The schedule has no applicant name.")
        packet.states = schedule.states
        packet.scheduleUSD = schedule.value
        packet.scheduleSource = schedule.source
        siteCount = schedule.locations
        packet.issues.push(...schedule.issues)
        continue
      }

      if (/\.txt$/i.test(file.name)) {
        const note = new TextDecoder("utf-8", { fatal: true }).decode(bytes)
        if (!note.trim() || note.includes("\0"))
          throw new IntakeError("Choose a readable UTF-8 text note.")
        packet.sender =
          note
            .match(/^From:[ \t]*(.+)$/im)?.[1]
            .trim()
            .slice(0, 160) ?? ""
        const subject = note.match(/^Subject:[ \t]*(.+)$/im)?.[1] ?? ""
        identify("", subject.match(/\bTF-\d+\b/i)?.[0] ?? "")
        add("note", "Broker note", packet.sender || "Text file")
        continue
      }

      if (new TextDecoder().decode(bytes.subarray(0, 5)) !== "%PDF-")
        throw new IntakeError(file.name + " is not a valid PDF.")
      const { text, totalPages } = await extractText(bytes, {
        pages: [1],
        mergePages: false,
      })
      const lines = text[0]
        .split(/\r?\n/)
        .map((s) => s.trim().replace(/\s+/g, " "))
        .filter(Boolean)
      const get = (label: string) =>
        lines
          .find((line) => line.startsWith(label + " "))
          ?.slice(label.length + 1)
          .trim() ?? ""
      const ref = lines[0]?.match(/\bTF-\d+\b/i)?.[0] ?? ""
      if (totalPages > 1)
        packet.issues.push(
          "Only page 1 of " +
            file.name +
            " was checked. Review additional pages."
        )
      if (
        lines.includes("Commercial insurance application") ||
        (get("Legal name") && get("Requested coverage"))
      ) {
        add("application", "Insurance application", "Page 1")
        packet.name = get("Legal name")
        identify(packet.name, ref)
        packet.construction = get("Construction (all sites)")
        packet.industry = get("Primary operations")
        packet.coverage = coverage(get("Requested coverage"))
        packet.effectiveDate = get("Requested effective date")
        packet.revenueUSD = amount(get("Annual revenue"))
        packet.glUSD = amount(get("Liability limit per occurrence"))
        packet.applicationUSD = amount(get("Total property value"))
        expectedLocations = amount(get("Property locations"))
        if (!packet.name)
          packet.issues.push("Check the legal name on the application.")
        if (!parseDate(packet.effectiveDate))
          packet.issues.push("Confirm the effective date.")
        if (packet.revenueUSD === null)
          packet.issues.push("Confirm annual revenue.")
      } else if (lines.includes("Loss history")) {
        add("loss", "Loss history", "Page 1")
        const name = lines[lines.indexOf("Loss history") + 1] ?? ""
        identify(name, ref)
        if (!name) packet.issues.push("Check the name on the loss report.")
        lossCoverage = coverage(get("Lines covered"))
        const [from, through] = get("Observation period").split(" to ")
        packet.lossPeriod = {
          from: parseDate(from ?? ""),
          through: parseDate(through ?? ""),
          issued: parseDate(get("Report issued")),
        }
        const claims = get("Reported claims")
        packet.claimCount = /^\d+$/.test(claims) ? amount(claims) : null
      } else {
        add(
          "other",
          "Other PDF",
          lines.length ? "Unrecognized layout" : "No readable text"
        )
        packet.issues.push(
          "Check " +
            file.name +
            " manually. " +
            (lines.length
              ? "The layout is unsupported."
              : "The scan needs OCR.")
        )
      }
    } catch (error) {
      if (error instanceof IntakeError) throw error
      throw new IntakeError(
        "Could not read " +
          file.name +
          ". Check the file format and remove password protection."
      )
    }
  }
  if (
    expectedApplicant !== undefined &&
    !names.has(expectedApplicant.trim().replace(/\s+/g, " ").toLowerCase())
  )
    throw new IntakeError("The document must identify the same applicant.")
  if (names.size > 1 || refs.size > 1)
    throw new IntakeError(
      "The applicant names or submission IDs do not match. Keep only files from one submission."
    )
  if (!packet.attachments.some((a) => a.kind === "application"))
    packet.issues.push("A readable application is missing.")
  if (
    expectedLocations !== null &&
    packet.scheduleUSD !== null &&
    siteCount !== expectedLocations
  )
    packet.issues.push(
      "The application and schedule list different numbers of locations."
    )
  if (
    packet.coverage === "gl" &&
    (packet.scheduleUSD !== null || packet.applicationUSD !== null)
  )
    packet.issues.push(
      "Confirm why property evidence accompanies liability-only coverage."
    )
  if (packet.claimCount !== null && lossCoverage !== packet.coverage)
    packet.issues.push(
      "Confirm that the loss report covers the requested lines."
    )
  if (!packet.sender)
    packet.issues.push("Confirm the broker contact in the covering note.")
  packet.reference = [...refs][0] ?? ""
  packet.fingerprint = [...hashes].sort().join(".")
  return packet
}
