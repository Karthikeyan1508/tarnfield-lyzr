import type { CorrectionPreview } from "./intake/model.ts"
export type MailItem = {
  id: string
  status:
    | "received"
    | "applied"
    | "approved"
    | "simulated"
    | "closed"
    | "accepted"
    | "uncertain"
  subject: string
  address: string
  reference: string
  at: string
  actor: string
  filenames: string[]
  submission: string | null
  number: string | null
  revision: number | null
  text: string | null
  reason: string | null
  review: string | null
  approvedBy: string | null
  eligible?: boolean
  gmail: boolean
  approvedAt: string | null
}
export type MailPreview = {
  token: string
  title: string
  correction?: CorrectionPreview
  summary?: string
}
export function brokerAddress(sender: string) {
  const address = (sender.match(/^[^<>\r\n]*<([^<>]+)>$/)?.[1] ?? sender)
    .trim()
    .toLowerCase()
  return /^[a-z0-9._%+-]+@[a-z0-9.-]+\.example$/.test(address) ? address : ""
}

export type Inspection = {
  sender: string
  subject: string
  text: string
  files: string[]
  match: string
}

export type GmailStatus = {
  state: "unconfigured" | "disconnected" | "connected" | "changed"
  account?: string
  senders?: number
  enabled: boolean
  delivery: boolean
}
export type GmailSync = {
  received: number
  skipped: number
  existing: number
  next?: string
}
export function mailAddress(sender: string) {
  const address = (sender.match(/^[^<>\r\n]*<([^<>]+)>$/)?.[1] ?? sender)
    .trim()
    .toLowerCase()
  return /^[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}$/.test(address) &&
    address.length <= 160
    ? address
    : ""
}
