import { z } from "zod"

export const version = "document-v5"
export const labels = {
  legal_name: "Applicant",
  operation: "Operations",
  coverage: "Coverage",
  effective_date: "Policy start",
  annual_revenue_usd: "Annual revenue",
  application_tiv_usd: "Property on application",
  schedule_tiv_usd: "Property on schedule",
  gl_per_occurrence_usd: "GL per occurrence",
  construction: "Construction",
  claims_count: "Reported claims",
  loss_window: "Claims period",
  loss_issued: "Report issue date",
  total_incurred_usd: "Incurred losses",
} as const
export type Field = keyof typeof labels
export const kinds = {
  application: "Application",
  schedule: "Schedule of values",
  loss: "Loss history",
  note: "Broker note",
  other: "Unclassified",
} as const
export const flags = {
  ambiguous: "Ambiguous wording",
  conflicting: "Conflicting information",
  unreadable: "Unreadable source",
  incomplete: "Incomplete information",
} as const
const keys = <T extends Record<string, string>>(x: T) =>
  Object.keys(x) as [keyof T & string, ...(keyof T & string)[]]
export const outputSchema = z.strictObject({
  documents: z.array(
    z.strictObject({ id: z.string(), kind: z.enum(keys(kinds)) })
  ),
  facts: z.array(
    z.strictObject({
      field: z.enum(keys(labels)),
      sourceId: z.string(),
      verbatim: z.string(),
    })
  ),
  concerns: z.array(
    z.strictObject({ sourceId: z.string(), reason: z.enum(keys(flags)) })
  ),
})
export type Output = z.infer<typeof outputSchema>
export type Citation = { filename: string; location: string; excerpt: string }
export type DocumentReport = {
  documents: (Output["documents"][number] & {
    filename: string
    check: boolean
  })[]
  facts: (Output["facts"][number] & Citation & { match: boolean })[]
  concerns: (Output["concerns"][number] & Citation)[]
  warnings: string[]
}
export type AgentRun<Report = DocumentReport> = {
  version: string
  runId: string
  at: string
  actor: string
  model: string
  report: Report
}
export type AgentState<Report = DocumentReport> = {
  configured: boolean
  canRun: boolean
  last: AgentRun<Report> | null
  failed: boolean
  pending: boolean
}
