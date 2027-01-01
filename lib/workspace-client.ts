import type { Directory, SessionInfo } from "./access"
import type { Owner } from "./ownership"
import type { Operations, CaseFilter } from "./operations"
import type { Decision, Reviewer } from "./decisions"
import type { BrokerState } from "./agents/broker"
import type { BriefState } from "./agents/brief"
import type { AgentState } from "./agents/document"
import type { Imported, CorrectionPreview } from "./intake/model"

export type StaffSession = {
  id: string
  name: string
  role: string
  administrator?: boolean
  reviewers: Reviewer[]
  owners?: Owner[]
}

export async function assignCase(
  reviewId: string,
  assignmentId: string | null,
  ownerId: string | null,
  reason: string
): Promise<Imported> {
  const response = await request(
    "case-assign",
    JSON.stringify({ reviewId, assignmentId, ownerId, reason })
  )
  return { ...(await response.json()), files: [] }
}

export async function submitReferral(
  reviewId: string,
  assignmentId: string | null,
  reason: string,
  change: { assigneeId: string } | { action: "quote" | "decline" }
): Promise<Decision> {
  return (
    await request(
      "referral",
      JSON.stringify({ reviewId, assignmentId, reason, ...change })
    )
  ).json()
}
export type WorkspaceState = {
  demo?: boolean
  staff?: StaffSession
  records?: Imported[]
}

export class WorkspaceRequestError extends Error {
  readonly status: number

  constructor(message: string, status: number) {
    super(message)
    this.status = status
  }
}

let currentAccount: string | undefined
async function request(op: string, body?: BodyInit) {
  const res = await fetch("/api/workspace?op=" + op, {
    method: "POST",
    headers: {
      "X-Tarnfield": "workspace",
      ...(currentAccount && op !== "login" && op !== "session"
        ? { "X-Tarnfield-Staff": currentAccount }
        : {}),
    },
    body,
    signal:
      op === "superflow-status" ||
      op === "superflow-history" ||
      op.startsWith("operations&") ||
      op === "workflow-monitor" ||
      op === "workflow-case"
        ? AbortSignal.timeout(20000)
        : undefined,
    cache: "no-store",
  })
  if (!res.ok) {
    const failure = await res.json().catch(() => ({}))
    if (
      res.status === 401 &&
      currentAccount &&
      op !== "login" &&
      op !== "session"
    )
      window.dispatchEvent(new Event("tarnfield-session-ended"))
    throw new WorkspaceRequestError(
      failure.error ||
        (res.status === 403
          ? "Your account cannot perform this action. Check your current view."
          : "Cannot reach the shared inbox."),
      res.status
    )
  }
  return res
}

export async function openWorkspace(key?: string): Promise<WorkspaceState> {
  const res = await request(key ? "login" : "session", key)
  const result: WorkspaceState = await res.json()
  currentAccount = result.staff?.id
  return result
}
export async function signOut() {
  await request("logout")
  currentAccount = undefined
}
export async function saveSubmission(
  files: File[],
  name: string
): Promise<Imported> {
  const data = new FormData()
  data.append("name", name)
  for (const file of files) data.append("files", file)
  const res = await request("import", data)
  return { ...(await res.json()), files: [] }
}
export async function getDocument(id: string, filename: string) {
  const res = await request("download", id)
  return new File([await res.blob()], filename)
}

export async function submitDecision(
  reviewId: string,
  action: Decision["action"],
  reason: string
): Promise<Decision> {
  return (
    await request("decision", JSON.stringify({ reviewId, action, reason }))
  ).json()
}

export async function approveCorrespondence(
  reviewId: string,
  runId: string,
  subject: string,
  body: string
): Promise<Imported> {
  const res = await request(
    "broker-approve",
    JSON.stringify({ reviewId, runId, subject, body })
  )
  return { ...(await res.json()), files: [] }
}
export async function previewCorrection(
  form: FormData
): Promise<CorrectionPreview> {
  return (await request("correction-preview", form)).json()
}
export async function saveCorrection(form: FormData): Promise<Imported> {
  const res = await request("correction-save", form)
  return { ...(await res.json()), files: [] }
}

export type RunStatus =
  "queued" | "running" | "completed" | "failed" | "interrupted"
export type WorkflowAttempt = {
  id: string
  submission: string
  inboxId: string
  name: string
  reference: string
  revision: number
  status: RunStatus
  trigger: "automatic" | "manual" | "recovery"
  actor: string
  version: string | null
  started: string
  seconds: number | null
  note: string | null
}
export type WorkflowOverview = {
  worker: "external" | "local" | "request"
  checked: number | null
  health:
    | "starting"
    | "checking"
    | "healthy"
    | "delayed"
    | "failed"
    | "unavailable"
    | null
  automatic: boolean
  limited: boolean
  runs: WorkflowAttempt[]
}
export async function loadOperations(
  filter: CaseFilter,
  page: number
): Promise<Operations> {
  return (
    await request(
      "operations&" + new URLSearchParams({ filter, page: String(page) })
    )
  ).json()
}
export async function loadWorkflows(): Promise<WorkflowOverview> {
  return (await request("workflow-monitor")).json()
}
export async function workflowCase(submission: string): Promise<Imported> {
  return {
    ...(await (await request("workflow-case", submission)).json()),
    files: [],
  }
}

type Stage = "document" | "brief" | "broker"
type Phase = "running" | "validating" | null
export type FlowEvent = {
  phase: Phase
  revision: number
  event: string
  at: string
  actor: string
  trigger: string
  stage: Stage | null
  run: string | null
  execution: string | null
  version: string | null
  recent: boolean
  message: string | null
}
export async function superflowHistory(reviewId: string): Promise<FlowEvent[]> {
  return (await request("superflow-history", reviewId)).json()
}
export type FlowStatus = {
  phase?: Phase
  recoverable?: boolean
  queued?: boolean
  stage?: Stage | null
  version?: string | null
  message?: string | null
  configured: boolean
  pending: boolean
  completed: number
  failed: boolean
}
export async function superflow(
  reviewId: string,
  run: boolean | "recover" = false
): Promise<FlowStatus> {
  return (
    await request(
      run === "recover"
        ? "superflow-recover"
        : run
          ? "superflow-run"
          : "superflow-status",
      reviewId
    )
  ).json()
}
export async function brokerDraft(
  reviewId: string,
  start = false
): Promise<BrokerState> {
  const response = await request(
    start ? "broker-draft" : "broker-status",
    reviewId
  )
  return response.json()
}

export async function underwritingBrief(
  reviewId: string,
  start = false
): Promise<BriefState> {
  const response = await request(
    start ? "brief-create" : "brief-status",
    reviewId
  )
  return response.json()
}

export async function documentRead(
  reviewId: string,
  start = false
): Promise<AgentState> {
  const response = await request(
    start ? "document-read" : "document-status",
    reviewId
  )
  return response.json()
}

export async function loadReport(
  reviewId: string
): Promise<import("./report").CaseReport> {
  return (await request("case-report", JSON.stringify({ reviewId }))).json()
}
export async function downloadCSV(
  kind: "submissions" | "decisions",
  filter: CaseFilter
) {
  const res = await request(kind + "-csv&filter=" + encodeURIComponent(filter))
  const url = URL.createObjectURL(await res.blob())
  const link = document.createElement("a")
  link.href = url
  link.download =
    kind === "decisions"
      ? "tarnfield-decisions.csv"
      : "tarnfield-" + filter + ".csv"
  link.click()
  setTimeout(() => URL.revokeObjectURL(url), 30000)
}

export async function sessionDetails(
  closeOthers = false
): Promise<SessionInfo> {
  return (await request(closeOthers ? "end-others" : "account")).json()
}
export async function getDirectory(): Promise<Directory> {
  return (await request("staff-list")).json()
}
export async function changeStaff(input: unknown): Promise<{ key?: string }> {
  return (await request("staff-change", JSON.stringify(input))).json()
}

export async function mailList(): Promise<import("./mail").MailItem[]> {
  return (await request("mail-list")).json()
}
export async function inspectEmail(
  file: File
): Promise<import("./mail").Inspection> {
  const form = new FormData()
  form.set("file", file)
  return (await request("mail-inspect", form)).json()
}
export async function receiveEmail(file: File): Promise<{ id: string }> {
  const form = new FormData()
  form.set("file", file)
  return (await request("mail-receive", form)).json()
}
export async function previewEmail(
  id: string,
  reason: string
): Promise<import("./mail").MailPreview> {
  return (await request("mail-preview", JSON.stringify({ id, reason }))).json()
}
export async function saveEmail(
  id: string,
  reason: string,
  token: string
): Promise<Imported> {
  return {
    ...(await (
      await request("mail-save", JSON.stringify({ id, reason, token }))
    ).json()),
    files: [],
  }
}
export async function pilotSend(
  approvalId: string,
  reviewId: string,
  recipient: string
) {
  await request(
    "mail-dispatch",
    JSON.stringify({ approvalId, reviewId, recipient })
  )
}
export async function sourceMail(id: string) {
  const blob = await (await request("mail-source", id)).blob()
  const link = document.createElement("a")
  link.href = URL.createObjectURL(blob)
  link.download = "broker-message.eml"
  link.click()
  setTimeout(() => URL.revokeObjectURL(link.href), 30000)
}

type GmailOps = {
  read: { text: string }
  status: import("./mail").GmailStatus
  start: { url: string }
  finish: { connected: true }
  disconnect: { revoked: boolean }
  sync: import("./mail").GmailSync
  send: { accepted: true }
}
export async function gmailAction<K extends keyof GmailOps>(
  action: K,
  input: object = {}
): Promise<GmailOps[K]> {
  return (await request("gmail-" + action, JSON.stringify(input))).json()
}
