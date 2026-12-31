import { extractText } from "unpdf"
import { readWorkbook } from "../intake/reader.ts"

type Source = { id: string; location: string; text: string }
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
    function add(location: string, raw: string) {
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
      doc.sources.push({
        id: id + "." + String(doc.sources.length + 1),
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
      for (const sheet of await readWorkbook(bytes)) {
        for (const [row, cells] of sheet.data.entries()) {
          for (const [col, value] of cells.entries()) {
            if (value != null)
              add(
                sheet.sheet + "!" + columnName(col + 1) + (row + 1),
                value instanceof Date
                  ? value.toISOString().slice(0, 10)
                  : String(value)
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

// Keep storage paths, internal identifiers, the original filenames and prior findings off the wire.
export function agentMessage(docs: SourceDocument[]) {
  return JSON.stringify({
    documents: docs.map(({ id, format, sources, limited }) => ({
      id,
      format,
      limited,
      sources,
    })),
  })
}
