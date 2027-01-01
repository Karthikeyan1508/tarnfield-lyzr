"use client"

import { useState } from "react"
import {
  FileCheck2,
  ClipboardCheck,
  TriangleAlert,
  Upload,
  X,
} from "lucide-react"
import { Button, buttonVariants } from "@/components/ui/button"
import { Badge } from "@/components/ui/badge"
import { Input } from "@/components/ui/input"
import { Textarea } from "@/components/ui/textarea"
import {
  Field,
  FieldGroup,
  FieldLabel,
  FieldDescription,
} from "@/components/ui/field"
import { Alert, AlertTitle, AlertDescription } from "@/components/ui/alert"
import {
  Dialog,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogClose,
} from "@/components/ui/dialog"
import {
  approveCorrespondence,
  previewCorrection,
  saveCorrection,
} from "@/lib/workspace-client"
import {
  checkSelection,
  type Imported,
  type CorrectionPreview,
  type Revision,
} from "@/lib/intake/model"
import { usd } from "@/lib/submissions"

export type FollowUpProps = {
  remote: NonNullable<Imported["remote"]>
  role: string
  onSaved: (record: Imported) => void
}

function Failure({ message }: { message: string }) {
  return (
    <Alert variant="destructive">
      <TriangleAlert />
      <AlertTitle>Could not complete the action</AlertTitle>
      <AlertDescription>{message}</AlertDescription>
    </Alert>
  )
}

export function ApproveMessage({
  remote,
  role,
  onSaved,
  runId,
  subject,
  body,
}: { runId: string; subject: string; body: string } & FollowUpProps) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState("")
  const [open, setOpen] = useState(false)
  const approval = remote.history[0]?.approval
  if (approval)
    return (
      <Alert>
        <ClipboardCheck />
        <AlertTitle>Approved · See Broker mail</AlertTitle>
        <AlertDescription>
          {approval.actor} · {new Date(approval.at).toLocaleString()}
        </AlertDescription>
      </Alert>
    )
  if (remote.decision) return null
  if (!["assistant", "underwriter", "senior", "cuo"].includes(role))
    return <p>Read-only access. Nothing has been sent.</p>
  async function approve() {
    setBusy(true)
    setError("")
    try {
      const updated = await approveCorrespondence(
        remote.reviewId,
        runId,
        subject,
        body
      )
      setOpen(false)
      onSaved(updated)
    } catch (e) {
      setError(
        e instanceof Error
          ? e.message
          : "Refresh the inbox to check the approval."
      )
    } finally {
      setBusy(false)
    }
  }
  return (
    <Dialog
      open={open}
      onOpenChange={(value) => {
        if (!busy) {
          setOpen(value)
          setError("")
        }
      }}
    >
      <DialogTrigger render={<Button />}>
        <ClipboardCheck data-icon="inline-start" />
        Review for approval
      </DialogTrigger>
      <DialogContent className="max-h-[90dvh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>Approve broker correspondence?</DialogTitle>
          <DialogDescription>
            Check the exact text below against the evidence. Approval records
            your name and time. It sends no email and makes no underwriting
            decision.
          </DialogDescription>
        </DialogHeader>
        <p className="leading-relaxed wrap-anywhere whitespace-pre-wrap">
          {"Subject: " + subject + "\n\n" + body}
        </p>
        {error && <Failure message={error} />}
        <DialogFooter>
          <DialogClose render={<Button disabled={busy} variant="outline" />}>
            Cancel
          </DialogClose>
          <Button onClick={approve} disabled={busy} aria-busy={busy}>
            {busy ? "Saving…" : "Approve exact text"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

export function Preview({ data }: { data: CorrectionPreview }) {
  return (
    <div className="flex flex-col gap-4">
      <p className="font-medium wrap-anywhere">
        {data.title} · {data.filename}
      </p>
      {data.excerpt && (
        <p className="max-h-40 overflow-y-auto text-sm leading-relaxed wrap-anywhere whitespace-pre-wrap">
          {data.excerpt}
        </p>
      )}
      <dl className="flex flex-col gap-2 text-sm">
        {data.changes.map((row) => (
          <div className="flex flex-col gap-1" key={row.label}>
            <dt className="text-muted-foreground">{row.label}</dt>
            <dd className="wrap-anywhere tabular-nums">
              {row.before} → {row.after}
            </dd>
          </div>
        ))}
      </dl>
      {!data.changes.length && (
        <p className="text-sm">
          No change to the extracted values. Check the new source before
          continuing.
        </p>
      )}
      <Alert>
        <FileCheck2 />
        <AlertTitle>
          Revision {data.revision} · {data.result.finding.replaceAll("_", " ")}
        </AlertTitle>
        <AlertDescription>
          {data.messages.length
            ? data.messages.join(" ")
            : "The guide checks are complete. A human underwriter still needs to review this case."}
        </AlertDescription>
      </Alert>
    </div>
  )
}

export function CorrectEvidence({
  remote,
  role,
  applicant,
  reference,
  onSaved,
}: FollowUpProps & { applicant: string; reference?: string }) {
  const [open, setOpen] = useState(false)
  const [file, setFile] = useState<File>()
  const [reason, setReason] = useState("")
  const [preview, setPreview] = useState<CorrectionPreview>()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState("")
  const refresh = remote.decision?.action === "refer"
  const reply = file?.name.toLowerCase().endsWith(".txt")
  const fileProblem =
    file &&
    (checkSelection([file]) ||
      (refresh && !/\.pdf$/i.test(file.name)
        ? "Choose a loss history PDF."
        : reply && file.size > 16384
          ? "The broker reply must be 16 KB or smaller."
          : ""))
  if (role !== "assistant") return null
  function reset() {
    setFile(undefined)
    setPreview(undefined)
    setReason("")
    setError("")
  }
  async function submit() {
    if (!file || fileProblem || !reason.trim() || busy) return
    const form = new FormData()
    form.set("file", file)
    form.set("reason", reason)
    form.set("reviewId", remote.reviewId)
    setError("")
    setBusy(true)
    try {
      if (!preview) setPreview(await previewCorrection(form))
      else {
        form.set("token", preview.token)
        const record = await saveCorrection(form)
        setOpen(false)
        reset()
        onSaved(record)
      }
    } catch (e) {
      setError(
        e instanceof Error ? e.message : "Check the evidence and try again."
      )
    } finally {
      setBusy(false)
    }
  }
  return (
    <Dialog
      open={open}
      onOpenChange={(value) => {
        if (!busy) {
          if (!value) reset()
          setOpen(value)
        }
      }}
    >
      <DialogTrigger render={<Button variant="outline" />}>
        <FileCheck2 data-icon="inline-start" />
        {refresh ? "Refresh loss report" : "Add corrected evidence"}
      </DialogTrigger>
      <DialogContent className="gap-4 sm:max-w-[35rem] sm:gap-6">
        <DialogHeader className="gap-2 pb-4 sm:gap-3 sm:pb-5">
          <DialogTitle>
            {refresh
              ? preview
                ? "Verify updated loss history"
                : "Refresh loss report"
              : preview
                ? "Verify the correction"
                : "Add corrected evidence"}
          </DialogTitle>
          <DialogDescription className="flex flex-wrap items-center gap-x-2 gap-y-1 leading-5 wrap-anywhere">
            {reference && <Badge variant="secondary">{reference}</Badge>}
            {applicant}
          </DialogDescription>
        </DialogHeader>
        <FieldGroup className={preview ? "hidden" : "gap-5"}>
          <Field className="gap-2">
            {file ? (
              <p className="font-semibold">
                {refresh ? "Updated loss history PDF" : "Selected document"}
              </p>
            ) : (
              <FieldLabel htmlFor="replacement" className="font-semibold">
                {refresh ? "Updated loss history PDF" : "Replacement file"}
              </FieldLabel>
            )}
            {file ? (
              <div className="flex items-center gap-3 rounded-lg border bg-muted/40 p-3">
                <FileCheck2
                  className="size-5 shrink-0 text-muted-foreground"
                  aria-hidden
                />
                <div className="min-w-0 flex-1" role="status">
                  <p className="font-medium wrap-anywhere">{file.name}</p>
                  <p className="mt-0.5 text-xs text-muted-foreground">
                    {file.size < 1024
                      ? file.size + " bytes"
                      : Math.ceil(file.size / 1024) + " KB"}
                  </p>
                </div>
                <Button
                  variant="ghost"
                  size="icon-sm"
                  aria-label="Remove file"
                  disabled={busy}
                  onClick={() => {
                    setFile(undefined)
                    setError("")
                  }}
                >
                  <X />
                </Button>
              </div>
            ) : (
              <div className="relative flex flex-col items-center justify-center gap-3 rounded-lg border border-dashed border-input bg-muted/30 px-3 py-3 text-center transition-colors focus-within:ring-2 focus-within:ring-ring hover:bg-muted/70 sm:py-5">
                <div
                  className="flex flex-wrap items-center justify-center gap-2.5"
                  aria-hidden
                >
                  <span
                    className={buttonVariants({
                      variant: "outline",
                      size: "sm",
                    })}
                  >
                    <Upload data-icon="inline-start" />
                    Choose file
                  </span>
                  <span className="hidden text-sm text-muted-foreground min-[380px]:inline">
                    or drop it here
                  </span>
                </div>
                <p
                  id="file-limits"
                  className="text-[0.8125rem] leading-5 text-muted-foreground"
                >
                  <span className="whitespace-nowrap">
                    {refresh ? "PDF" : "PDF or XLSX"} up to 5 MB
                  </span>
                  {!refresh && (
                    <>
                      <span className="hidden sm:inline"> · </span>
                      <span className="block whitespace-nowrap sm:inline">
                        UTF-8 TXT up to 16 KB
                      </span>
                    </>
                  )}
                </p>
                <Input
                  id="replacement"
                  type="file"
                  className="absolute inset-0 h-full cursor-pointer opacity-0 file:cursor-pointer"
                  aria-describedby="file-limits file-guidance"
                  accept={refresh ? ".pdf" : ".pdf,.xlsx,.txt"}
                  disabled={busy}
                  onChange={(e) => {
                    setFile(e.target.files?.[0])
                    setError("")
                  }}
                />
              </div>
            )}
            <FieldDescription
              id="file-guidance"
              className="text-[0.8125rem] leading-5"
            >
              {refresh
                ? "Match the applicant, reference and coverage. Include five continuous years of history issued within 90 days."
                : reply
                  ? "Check the sender independently. Match the From and Subject headers and include one confirmation line, such as “Confirmed property value: $10,800,000”."
                  : "Match the case reference on the application, loss report, Locations workbook or broker reply."}
            </FieldDescription>
            {fileProblem && <Failure message={fileProblem} />}
          </Field>
          <Field className="gap-2">
            <div className="flex items-center justify-between gap-2">
              <FieldLabel htmlFor="correction-reason" className="font-semibold">
                Verification reason
              </FieldLabel>
              <span
                aria-hidden
                className="text-xs text-muted-foreground tabular-nums"
              >
                {reason.length} / 800
              </span>
            </div>
            <Textarea
              id="correction-reason"
              className="max-h-44 min-h-20 resize-y leading-relaxed sm:min-h-24"
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              disabled={busy}
              maxLength={800}
              placeholder="What changed, and how did you verify it?"
            />
          </Field>
        </FieldGroup>
        {preview && (
          <>
            <FieldDescription>
              {refresh
                ? "The referral and assignment stay in place. The reviewer must check the new evidence before deciding."
                : "Saving starts a new review and keeps earlier evidence and approvals in History. If enabled, SuperFlow sends updated evidence to Lyzr and may use credits."}
            </FieldDescription>
            <Preview data={preview} />
            <div className="flex flex-col gap-1.5 text-sm">
              <p className="font-semibold">Verification reason</p>
              <p className="leading-relaxed wrap-anywhere whitespace-pre-wrap">
                {reason}
              </p>
            </div>
          </>
        )}
        {error && <Failure message={error} />}
        <DialogFooter className="gap-2">
          <span className="text-center text-xs text-muted-foreground sm:mr-auto">
            Synthetic files only
          </span>
          {preview ? (
            <Button
              variant="outline"
              disabled={busy}
              onClick={() => {
                setPreview(undefined)
                setError("")
              }}
            >
              Back
            </Button>
          ) : (
            <DialogClose render={<Button disabled={busy} variant="outline" />}>
              Cancel
            </DialogClose>
          )}
          <Button
            onClick={submit}
            disabled={busy || !file || !!fileProblem || !reason.trim()}
            aria-busy={busy}
          >
            {busy
              ? "Working…"
              : preview
                ? "Verify and save revision"
                : "Preview correction"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

export function ReviewHistory({ history }: { history: Revision[] }) {
  return history.map((r) => (
    <li key={r.revision} className="flex flex-col gap-2 wrap-anywhere">
      <div className="flex flex-wrap items-center gap-2">
        <h3 className="font-semibold">Revision {r.revision}</h3>
        <Badge variant="outline">{r.finding.replaceAll("_", " ")}</Badge>
      </div>
      <p className="text-xs text-muted-foreground">
        {r.actor} · {new Date(r.at).toLocaleString()}
      </p>
      {r.source && (
        <p>
          {r.source} · {r.reason}
        </p>
      )}
      {r.issued && (
        <p>
          Loss report issued {r.issued} · Claims {r.claimCount ?? "Unknown"}
        </p>
      )}
      {r.applicationUSD != null && (
        <p>
          Application {usd(r.applicationUSD)}
          {r.scheduleUSD != null && " · Schedule " + usd(r.scheduleUSD)}
          {r.propertyUSD != null && " · Reviewed " + usd(r.propertyUSD)}
        </p>
      )}
      {r.approval && (
        <Alert>
          <ClipboardCheck />
          <AlertTitle>Approved · Check Broker mail for delivery</AlertTitle>
          <AlertDescription>
            <p>
              {r.approval.actor} · {new Date(r.approval.at).toLocaleString()}
            </p>
            <p className="whitespace-pre-wrap">{r.approval.text}</p>
          </AlertDescription>
        </Alert>
      )}
    </li>
  ))
}
