import { printedValue, locationSheet } from "../intake/layout.ts"
import { extractText } from "unpdf"
import type { Field } from "../agents/document.ts"
import { amount, readWorkbook } from "../intake/reader.ts"

type Source = { id: string; location: string; text: string; field?: Field }

// Derive citation hints only from the current document, never from saved answers.
const pdfLabels: [Field, string][] = [
  ["legal_name", "Legal name"],
  ["operation", "Primary operations"],
  ["coverage", "Requested coverage"],
  ["effective_date", "Requested effective date"],
  ["annual_revenue_usd", "Annual revenue"],
  ["application_tiv_usd", "Total property value"],
  ["gl_per_occurrence_usd", "Liability limit per occurrence"],
  ["construction", "Construction (all sites)"],
  ["claims_count", "Reported claims"],
  ["loss_window", "Observation period"],
  ["loss_issued", "Report issued"],
  ["total_incurred_usd", "Total incurred"],
]

export function citedValue(source: Source) {
  if (source.field === "schedule_tiv_usd") return source.text
  const label = pdfLabels.find(([field]) => field === source.field)?.[1]
  if (label) return printedValue(source.text, label)
}

function printedTotalRow(data: unknown[][]) {
  const header = data.findIndex(
    (row) =>
      row[1] === "Location" &&
      row[3] === "Buildings" &&
      row[4] === "Contents" &&
      row[5] === "Total value"
  )
  const total = data.findIndex((row) => row[1] === "Total property value")
  if (
    header < 0 ||
    total <= header + 1 ||
    data.some((row, i) => i !== total && row[1] === "Total property value")
  )
    return
  return total
}

export type SourceDocument = {
  id: string
  filename: string
  format: "pdf" | "workbook" | "text"
  sources: Source[]
  limited: boolean
}

function columnName(n: number): string {
  return (
    (n > 26 ? columnName(Math.floor((n - 1) / 26)) : "") +
    String.fromCharCode(65 + ((n - 1) % 26))
  )
}
export async function readSources(files: File[]) {
  const docs: SourceDocument[] = []
  for (const [index, file] of files.entries()) {
    const lower = file.name.toLowerCase()
    const id = "D" + (index + 1)
    const doc: SourceDocument = {
      id,
      filename: file.name,
      format: lower.endsWith(".pdf")
        ? "pdf"
        : lower.endsWith(".xlsx")
          ? "workbook"
          : "text",
      sources: [],
      limited: false,
    }
    let size = 0
    function add(
      location: string,
      raw: string,
      cellId?: string,
      field?: Field
    ) {
      const text = raw
        .replace(/\s+/g, " ")
        .trim()
        .replace(/[\w.+-]+@[\w.-]+\.[a-z]{2,}/gi, "[email removed]")
      if (!text) return
      if (
        doc.sources.length >= 100 ||
        size + text.length > 4800 ||
        text.length > 500
      ) {
        doc.limited = true
        return
      }
      size += text.length
      if (doc.format === "pdf")
        field = pdfLabels.find(
          ([, label]) => printedValue(text, label) !== undefined
        )?.[0]
      doc.sources.push({
        id: id + "." + (cellId ?? doc.sources.length + 1),
        field,
        location,
        text,
      })
    }
    const bytes = new Uint8Array(await file.arrayBuffer())
    if (doc.format === "pdf") {
      const pdf = await extractText(bytes, {
        pages: [1, 2, 3, 4, 5],
        mergePages: false,
      })
      doc.limited = pdf.totalPages > 5
      for (const [page, text] of pdf.text.entries()) {
        if (!text.trim()) doc.limited = true
        text.split(/\r?\n/).forEach((line) => add("Page " + (page + 1), line))
      }
    } else if (doc.format === "workbook") {
      const sheets = await readWorkbook(bytes)
      for (const [index, sheet] of sheets.entries()) {
        const total =
          sheets.length === 1 && locationSheet(sheet.sheet)
            ? printedTotalRow(sheet.data)
            : undefined
        for (const [row, cells] of sheet.data.entries()) {
          for (const [col, value] of cells.entries()) {
            if (value == null) continue
            const address = columnName(col + 1) + (row + 1)
            add(
              sheet.sheet + "!" + address,
              value instanceof Date
                ? value.toISOString().slice(0, 10)
                : String(value),
              "S" + (index + 1) + "." + address,
              row === total && col === 5 ? "schedule_tiv_usd" : undefined
            )
          }
        }
      }
    } else {
      new TextDecoder()
        .decode(bytes)
        .split(/\r?\n/)
        .forEach((line, i) => add("Line " + (i + 1), line))
    }
    if (!doc.sources.length) doc.limited = true
    docs.push(doc)
  }
  return docs
}

// Normalize only for comparison. The exact original source text is still required.
export function propertyTotals(doc: SourceDocument) {
  return doc.sources.flatMap((source) => {
    const { id, field } = source
    if (field !== "application_tiv_usd" && field !== "schedule_tiv_usd")
      return []
    const verbatim = citedValue(source)
    if (!verbatim) return []
    const amountUSD = amount(verbatim)
    return amountUSD === null
      ? []
      : [{ field, sourceId: id, verbatim, amountUSD }]
  })
}

// Keep storage paths, internal identifiers, the original filenames and prior findings off the wire.
export function agentMessage(docs: SourceDocument[]) {
  return JSON.stringify({
    documents: docs.map(({ id, format, sources, limited }) => ({
      id,
      format,
      limited,
      sources: sources.map((source) => ({
        ...source,
        verbatim: citedValue(source),
      })),
    })),
    citationRules: {
      facts:
        "For tagged sources copy field, id as sourceId, and verbatim exactly. Never include the label or copy the full line from text. For schedule_tiv_usd cite only the tagged grand total cell. Omit it if absent.",
      concerns:
        "A document id is never a sourceId. Copy the full sourceId from each affected fact. Return [] when there is no specific issue. Currency formatting alone is not an issue.",
      propertyComparison:
        "Compare amountUSD only. If the two amounts are equal, neither source is conflicting. If different, mark both sourceId values as conflicting. Keep verbatim unchanged.",
      propertyTotals: docs.flatMap(propertyTotals),
    },
  })
}
