"use client"

import { useState } from "react"
import { FileCheck2, ClipboardCheck, TriangleAlert } from "lucide-react"
import { Button } from "@/components/ui/button"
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
import type { Imported, CorrectionPreview, Revision } from "@/lib/intake/model"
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
        <AlertTitle>Approved · Not sent</AlertTitle>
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

function Preview({ data }: { data: CorrectionPreview }) {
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

export function CorrectEvidence({ remote, role, onSaved }: FollowUpProps) {
  const [open, setOpen] = useState(false)
  const [file, setFile] = useState<File>()
  const [reason, setReason] = useState("")
  const [preview, setPreview] = useState<CorrectionPreview>()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState("")
  const refresh = remote.decision?.action === "refer"
  if (role !== "assistant") return null
  function reset() {
    setFile(undefined)
    setPreview(undefined)
    setReason("")
    setError("")
  }
  async function submit() {
    if (!file || !reason.trim() || busy) return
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
      <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>
            {refresh
              ? preview
                ? "Verify updated loss history"
                : "Refresh loss report"
              : preview
                ? "Verify the correction"
                : "Add corrected evidence"}
          </DialogTitle>
          <DialogDescription>
            {refresh
              ? "Synthetic files only. Saving adds a revision to the same referral. The assigned reviewer must check the new evidence before deciding."
              : preview
                ? "Saving creates a new review. Originals and approvals stay in History. Agent results must be regenerated for the new review."
                : "Synthetic files only. Preview one corrected document for this case before saving. No agent runs automatically."}
          </DialogDescription>
        </DialogHeader>
        <FieldGroup className={preview ? "hidden" : undefined}>
          <Field>
            <FieldLabel htmlFor="replacement">
              {refresh
                ? "Updated loss history PDF"
                : "Corrected document or broker confirmation"}
            </FieldLabel>
            <Input
              id="replacement"
              type="file"
              accept={refresh ? ".pdf" : ".pdf,.xlsx,.txt"}
              disabled={busy}
              onChange={(e) => {
                setFile(e.target.files?.[0])
                setError("")
              }}
            />
            <FieldDescription>
              {refresh
                ? "Include the same applicant, reference and coverage, with five continuous years of history issued within 90 days. Maximum 5 MB."
                : "Use a revised application or loss history PDF, a Locations workbook, or a UTF-8 TXT confirmation. Include the same submission reference. Maximum 5 MB for PDF or XLSX and 16 KB for TXT."}
            </FieldDescription>
            {!refresh &&
              (!file || file.name.toLowerCase().endsWith(".txt")) && (
                <FieldDescription>
                  For a property dispute, the reply must include matching From
                  and Subject headers and one line such as “Confirmed property
                  value: $10,800,000”. Check the sender independently.
                </FieldDescription>
              )}
          </Field>
          <Field>
            <FieldLabel htmlFor="correction-reason">
              Verification reason
            </FieldLabel>
            <Textarea
              id="correction-reason"
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              disabled={busy}
              maxLength={800}
              placeholder="Explain what changed and how you checked the source."
            />
          </Field>
        </FieldGroup>
        {preview && (
          <>
            <Preview data={preview} />
            <p className="text-sm wrap-anywhere">
              Verification reason · {reason}
            </p>
          </>
        )}
        {error && <Failure message={error} />}
        <DialogFooter>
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
            disabled={busy || !file || !reason.trim()}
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
          <AlertTitle>Approved · Not sent</AlertTitle>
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
