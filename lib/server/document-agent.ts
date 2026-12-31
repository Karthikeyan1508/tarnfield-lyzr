import { randomUUID } from "node:crypto"
import {
  outputSchema,
  labels,
  type DocumentReport,
  type Field,
} from "../agents/document.ts"
import type { Packet } from "../intake/model.ts"
import { amount as parseAmount, parseDate } from "../intake/reader.ts"
import {
  agentMessage,
  citedValue,
  propertyTotals,
  type SourceDocument,
} from "./sources.ts"

export const endpoint = "https://agent-prod.studio.lyzr.ai/v3/inference/chat/"
export class AgentError extends Error {
  code: string
  constructor(code: string) {
    super(code)
    this.code = code
  }
}
function check(test: unknown): asserts test {
  if (!test) throw new AgentError("invalid_output")
}
function present(packet: Packet) {
  const window = packet.lossPeriod
  return {
    legal_name: packet.name,
    operation: packet.industry,
    construction: packet.construction,
    effective_date: packet.effectiveDate,
    annual_revenue_usd: packet.revenueUSD,
    application_tiv_usd: packet.applicationUSD,
    schedule_tiv_usd: packet.scheduleUSD,
    gl_per_occurrence_usd: packet.glUSD,
    claims_count: packet.claimCount,
    loss_window:
      window?.from && window.through
        ? window.from + "/" + window.through
        : null,
    loss_issued: window?.issued,
    coverage: packet.coverage,
    total_incurred_usd: null,
  }
}
function normalized(field: Field, text: string) {
  if (field.endsWith("_usd") || field === "claims_count")
    return parseAmount(text)
  if (field === "coverage")
    return (
      {
        "commercial property and general liability": "both",
        "general liability": "gl",
        "general liability only": "gl",
        "commercial property": "property",
        "commercial property only": "property",
      } as Record<string, string>
    )[text.toLowerCase()]
  if (field === "loss_window")
    return text.split(" to ").map(parseDate).join("/")
  if (field === "loss_issued") return parseDate(text)
  return text
}
function expectedKind(field: Field) {
  if (field === "schedule_tiv_usd") return "schedule"
  if (
    [
      "loss_issued",
      "loss_window",
      "claims_count",
      "total_incurred_usd",
    ].includes(field)
  )
    return "loss"
  return "application"
}
export function verifyOutput(
  data: unknown,
  docs: SourceDocument[],
  packet: Packet
): DocumentReport {
  const parsed = outputSchema.safeParse(data)
  check(parsed.success)
  const { documents, facts, concerns } = parsed.data
  check(
    docs.length > 0 &&
      documents.length === docs.length &&
      new Set(documents.map((d) => d.id)).size === docs.length
  )
  check(facts.length <= 40 && concerns.length <= 24)
  const original = present(packet)
  const warnings = new Set<string>()
  const indexed = new Map(
    docs.flatMap((doc) => doc.sources.map((s) => [s.id, { doc, s }] as const))
  )
  check(indexed.size === docs.reduce((n, d) => n + d.sources.length, 0))
  const tagged = new Set(Array.from(indexed.values(), ({ s }) => s.field))
  const classifications = documents.map((d) => {
    const doc = docs.find((item) => item.id === d.id)
    check(doc)
    const expected = packet.attachments.find(
      (x) => x.filename === doc.filename
    )?.kind
    const needsCheck = expected !== d.kind || d.kind === "other" || doc.limited
    if (needsCheck)
      warnings.add(
        "Check the original " +
          doc.filename +
          " for unclassified, incomplete or conflicting evidence."
      )
    return { ...d, filename: doc.filename, check: needsCheck }
  })
  const seen = new Set<string>()
  function cite(sourceId: string) {
    const ref = indexed.get(sourceId)
    check(ref)
    return {
      filename: ref.doc.filename,
      location: ref.s.location,
      excerpt: ref.s.text,
    }
  }
  const readings = facts.map((f) => {
    const ref = indexed.get(f.sourceId)
    check(ref)
    const { doc, s } = ref
    // A verbatim number can also occur in a subtotal or an individual claim.
    if (s.field || tagged.has(f.field))
      check(s.field === f.field && citedValue(s) === f.verbatim)
    if (f.field === "schedule_tiv_usd")
      check(doc.format === "workbook" && s.field === f.field)
    const source = cite(f.sourceId)
    const key = f.field + "@" + f.sourceId
    check(
      !seen.has(key) &&
        f.verbatim.length <= 300 &&
        f.verbatim.trim() === f.verbatim &&
        f.verbatim.length > 0
    )
    seen.add(key)
    check(source.excerpt.includes(f.verbatim))
    const value = normalized(f.field, f.verbatim)
    if (f.field.endsWith("_usd") || f.field === "claims_count") {
      const tokens: string[] =
        source.excerpt.match(
          /(?<![\w.,$+()-])\$?\d[\d,]*(?:\.\d+)?(?![\w.,%()-])/g
        ) ?? []
      check(value !== null && tokens.includes(f.verbatim))
      if (f.field === "claims_count") check(/^\d+$/.test(f.verbatim))
    }
    const expected = expectedKind(f.field)
    const sameKind = classifications.some(
      (d) => d.id === doc.id && d.kind === expected && !d.check
    )
    const match =
      sameKind &&
      original[f.field] !== null &&
      !!String(original[f.field] ?? "") &&
      original[f.field] === value
    return { ...f, ...source, match }
  })
  // Compare printed values, independently of the saved sum of location rows.
  const printed = docs.flatMap(propertyTotals)
  if (printed.length === 2 && printed[0].field !== printed[1].field) {
    for (const total of printed)
      check(
        readings.some(
          (f) => f.field === total.field && f.sourceId === total.sourceId
        )
      )
  }
  const applications = readings.filter((f) => f.field === "application_tiv_usd")
  const schedules = readings.filter((f) => f.field === "schedule_tiv_usd")
  if (applications.length === 1 && schedules.length === 1) {
    const application = applications[0],
      schedule = schedules[0]
    const differ =
      parseAmount(application.verbatim) !== parseAmount(schedule.verbatim)
    for (const fact of [application, schedule]) {
      const flagged = concerns.some(
        (c) => c.reason === "conflicting" && c.sourceId === fact.sourceId
      )
      check(flagged === differ)
    }
  }
  for (const field of Object.keys(labels) as Field[]) {
    const values = readings.filter((f) => f.field === field)
    if (
      values.length === 0 &&
      original[field] != null &&
      original[field] !== ""
    )
      warnings.add(labels[field] + " was not located by the agent.")
    if (new Set(values.map((f) => normalized(field, f.verbatim))).size > 1) {
      warnings.add(
        "Conflicting candidates for " + labels[field] + ". Check each source."
      )
      for (const v of values) v.match = false
    }
  }
  if (
    packet.applicationUSD !== null &&
    packet.scheduleUSD !== null &&
    packet.applicationUSD !== packet.scheduleUSD
  ) {
    warnings.add(
      "The application and schedule differ. Ask the broker to confirm the property total."
    )
  }
  if (!readings.length)
    warnings.add("No fields could be supported. Review all original documents.")
  return {
    documents: classifications,
    facts: readings,
    concerns: concerns.map((c) => ({ ...c, ...cite(c.sourceId) })),
    warnings: [...warnings],
  }
}
export function lyzrConfig() {
  const key = process.env.LYZR_API_KEY?.trim()
  const id = process.env.LYZR_DOCUMENT_AGENT_ID?.trim()
  if (!key || !id) return null
  return {
    key,
    id,
    model:
      process.env.LYZR_DOCUMENT_MODEL?.trim() ||
      "Unspecified in Studio settings",
  }
}
export async function runDocumentAgent(
  docs: SourceDocument[],
  packet: Packet,
  runId: string = randomUUID(),
  config = lyzrConfig(),
  send: typeof fetch = fetch
) {
  if (!config) throw new AgentError("not_configured")
  if (!docs.some((d) => d.sources.length)) throw new AgentError("unreadable")
  let response: Response
  try {
    response = await send(endpoint, {
      method: "POST",
      cache: "no-store",
      redirect: "error",
      signal: AbortSignal.timeout(45000),
      headers: { "content-type": "application/json", "x-api-key": config.key },
      body: JSON.stringify({
        agent_id: config.id,
        user_id: "tarnfield-" + runId + "@example.com",
        session_id: runId,
        message: agentMessage(docs),
      }),
    })
  } catch {
    throw new AgentError("unavailable")
  }
  if (!response.ok)
    throw new AgentError(
      [401, 403].includes(response.status)
        ? "credentials"
        : response.status === 429
          ? "rate_limited"
          : "unavailable"
    )
  try {
    const raw = await response.text()
    check(raw.length < 128000)
    const body = JSON.parse(raw)
    const data =
      typeof body.response === "string"
        ? JSON.parse(body.response)
        : body.response
    return verifyOutput(data, docs, packet)
  } catch {
    throw new AgentError("invalid_output")
  }
}
