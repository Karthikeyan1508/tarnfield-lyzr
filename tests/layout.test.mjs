import { test } from "node:test"
import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import { zipSync, strToU8 } from "fflate"
import { pdfFixture } from "./helpers/pdf.mjs"
import { readPacket, readWorkbook } from "../lib/intake/reader.ts"
import {
  readSources,
  citedValue,
  propertyTotals,
} from "../lib/server/sources.ts"
import { assess } from "../lib/submissions.ts"

function sheets(data, duplicate = false) {
  const archive = {}
  const xml = (path, body) =>
    (archive[path] = strToU8('<?xml version="1.0" encoding="UTF-8"?>' + body))
  const main = "http://schemas.openxmlformats.org/spreadsheetml/2006/main"
  const rel =
    "http://schemas.openxmlformats.org/officeDocument/2006/relationships"
  const tables = [[data[6]], [duplicate ? data[6] : data[7], data[8]]]
  xml(
    "xl/workbook.xml",
    '<workbook xmlns="' +
      main +
      '" xmlns:r="' +
      rel +
      '"><sheets>' +
      tables
        .map(
          (_, i) =>
            '<sheet name="Locations ' +
            (i + 1) +
            '" sheetId="' +
            (i + 1) +
            '" r:id="rId' +
            (i + 1) +
            '"/>'
        )
        .join("") +
      "</sheets></workbook>"
  )
  xml(
    "xl/_rels/workbook.xml.rels",
    '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
      tables
        .map(
          (_, i) =>
            '<Relationship Id="rId' +
            (i + 1) +
            '" Type="' +
            rel +
            '/worksheet" Target="worksheets/sheet' +
            (i + 1) +
            '.xml"/>'
        )
        .join("") +
      "</Relationships>"
  )
  for (const [i, rows] of tables.entries()) {
    const total = rows.reduce((s, r) => s + r[3] + r[4], 0)
    const lines = [
      data[4],
      data[5],
      ...rows,
      [null, "Total property value", null, null, null, total],
    ]
    xml(
      "xl/worksheets/sheet" + (i + 1) + ".xml",
      '<worksheet xmlns="' +
        main +
        '"><sheetData>' +
        lines
          .map(
            (row, j) =>
              '<row r="' +
              (j + 1) +
              '">' +
              row
                .map((v, k) =>
                  v == null
                    ? ""
                    : '<c r="' +
                      String.fromCharCode(65 + k) +
                      (j + 1) +
                      '" t="' +
                      (typeof v === "number" ? "n" : "str") +
                      '"><v>' +
                      v +
                      "</v></c>"
                )
                .join("") +
              "</row>"
          )
          .join("") +
        "</sheetData></worksheet>"
    )
  }
  return new File([zipSync(archive)], "regions.xlsx")
}
for (const [folder, name, ref, value, claims] of [
  ["intake", "Birchway Office Supply", "TF-1047", 10800000, 1],
  ["submissions/TF-1043", "Cedar Books LLC", "TF-1043", 10000000, 0],
]) {
  const src = (file) =>
    readFileSync(
      new URL("../public/demo/" + folder + "/" + file, import.meta.url)
    )
  test(
    name +
      " aggregates distinct site IDs and does not cite a subtotal as a grand total",
    async () => {
      const data = (await readWorkbook(src("schedule.xlsx")))[0].data
      const regions = sheets(data)
      const files = ["application.pdf", "loss-runs.pdf", "email.txt"].map(
        (f) => new File([src(f)], f)
      )
      const packet = await readPacket([...files, regions])
      assert.equal(packet.scheduleUSD, value)
      assert.deepEqual(packet.issues, [])
      assert.equal(packet.claimCount, claims)
      assert.equal(assess(packet).held, claims === 1)
      assert.equal(
        packet.scheduleSource,
        "Locations 1!D3:E3 · Locations 2!D3:E4"
      )
      const [doc] = await readSources([regions])
      assert.deepEqual(propertyTotals(doc), [])
      await assert.rejects(readPacket([sheets(data, true)]), /unique Site ID/)
    }
  )
  test(
    name +
      " alternate layouts retain exact citation values and reject competing facts",
    async () => {
      const lines = [
        "Applicant name: " + name,
        "Case " + ref,
        "Coverage requested: Commercial property and general liability",
        "Total insured value: $" + value,
        "Effective date: 01 Apr 2027",
        "Annual sales: $23000000",
        "Business activity: Book sales",
      ]
      const pdf = (lines) => new File([pdfFixture(lines)], "alternate.pdf")
      const loss = new File(
        [
          pdfFixture([
            "Loss runs",
            "Named insured: " + name,
            ref,
            "Claim count: " + claims,
            "Issue date: 10 Dec 2026",
            "Loss period: 01 Dec 2021 to 30 Nov 2026",
            "Coverage lines: Commercial property and general liability",
          ]),
        ],
        "history.pdf"
      )
      const files = [pdf(lines), loss]
      const packet = await readPacket(files)
      assert.equal(packet.name, name)
      assert.equal(packet.reference, ref)
      assert.equal(packet.applicationUSD, value)
      assert.equal(packet.claimCount, claims)
      const [app, report] = await readSources(files)
      assert.equal(propertyTotals(app)[0].verbatim, "$" + value)
      assert.equal(
        citedValue(report.sources.find((s) => s.field === "claims_count")),
        String(claims)
      )
      await assert.rejects(
        readPacket([pdf([...lines, "Total property value: $1"])]),
        /Conflicting/
      )
      await assert.rejects(
        readPacket([pdf([...lines, "TF-0000"])]),
        /Multiple submission/
      )
    }
  )
}
