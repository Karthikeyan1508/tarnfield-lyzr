import type { Assignment } from "../ownership.ts"
import type { Decision } from "../decisions.ts"
import type { Facts, LossPeriod } from "../../reference/appetite.ts"

export type Attachment = {
  hash: string
  title: string
  filename: string
  kind: "application" | "schedule" | "loss" | "note" | "other"
  source: string
}

export type Approval = {
  runId: string
  actor: string
  at: string
  text: string
}
export type Revision = {
  issued: string | null
  claimCount: number | null
  revision: number
  at: string
  actor: string
  reason: string | null
  source: string | null
  finding: string
  applicationUSD: number | null
  scheduleUSD: number | null
  propertyUSD: number | null
  approval: Approval | null
}
export type Confirmation = {
  amountUSD: number
  evidenceId: string
  actorId: string
  reason: string
  filename: string
  locator: string
}
export type CorrectionPreview = {
  token: string
  title: string
  filename: string
  excerpt: string
  revision: number
  result: ReturnType<typeof import("../../reference/appetite.ts").evaluate>
  changes: { label: string; before: string; after: string }[]
  messages: string[]
}

export type Packet = {
  confirmation?: Confirmation
  name: string
  industry: string
  sender: string
  effectiveDate: string
  coverage: Facts["coverage"]
  applicationUSD: number | null
  scheduleUSD: number | null
  scheduleSource: string
  glUSD: number | null
  revenueUSD: number | null
  lossPeriod: LossPeriod | null
  states: string[]
  construction: string
  claimCount: number | null
  reference: string
  attachments: Attachment[]
  issues: string[]
  fingerprint: string
}

export type Imported = {
  id: string
  packet: Packet
  remote?: {
    author: string
    assignments?: Assignment[]
    decision?: Decision | null
    reviewId: string
    revision: number
    history: Revision[]
    archived: {
      title: string
      filename: string
      source: string
      documentId: string
    }[]
    reviewedOn: string
    docs: Record<string, string>
    result: ReturnType<typeof import("../../reference/appetite.ts").evaluate>
  }
  receivedAt: string
  files: File[]
}

export function checkSelection(files: File[]) {
  if (!files.length) return "Select at least one document."
  if (files.length > 6) return "Choose up to six files for one applicant."
  if (files.reduce((sum, f) => sum + f.size, 0) > 15 * 1024 * 1024)
    return "Keep the packet under 15 MB."
  const names = new Set<string>()
  for (const f of files) {
    if (!/\.(pdf|xlsx|txt)$/i.test(f.name))
      return f.name + " is unsupported. Choose PDF, XLSX or TXT."
    if (!f.size) return f.name + " is empty. Choose a file with content."
    if (f.size > 5 * 1024 * 1024) return f.name + " exceeds 5 MB."
    if (names.has(f.name.toLowerCase()))
      return "A file named " + f.name + " is already included."
    names.add(f.name.toLowerCase())
  }
}

export function newRecord(
  packet: Packet,
  files: File[],
  previous: Imported[]
): Imported {
  if (previous.some((row) => row.packet.fingerprint === packet.fingerprint))
    throw new Error("These documents are already in your inbox.")
  return {
    id: "IN-" + (1001 + previous.length),
    packet,
    files,
    receivedAt: new Date().toISOString(),
  }
}
