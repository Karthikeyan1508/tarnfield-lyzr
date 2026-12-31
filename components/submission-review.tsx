"use client"

import { useState } from "react"
import {
  CircleAlert,
  ClipboardCheck,
  ExternalLink,
  Download,
  FileSpreadsheet,
  FileText,
  Mail,
  MailOpen,
} from "lucide-react"
import {
  DecisionControls,
  DecisionSummary,
} from "@/components/underwriting-decision"
import type { StaffSession } from "@/lib/workspace-client"
import { isUnderwriter, outcome, type Decision } from "@/lib/decisions"
import { ReviewAgents } from "@/components/review-agents"
import { CaseStatus } from "@/components/case-labels"
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog"
import { Field, FieldGroup, FieldLabel } from "@/components/ui/field"
import { Separator } from "@/components/ui/separator"
import {
  SheetClose,
  SheetContent,
  SheetDescription,
  SheetFooter,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet"
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs"
import { Textarea } from "@/components/ui/textarea"
import {
  assistant,
  usd,
  type CaseDocument,
  type Submission,
  type Verification,
} from "@/lib/submissions"
import { getDocument } from "@/lib/workspace-client"
import { guide } from "@/reference/appetite"

import {
  CorrectEvidence,
  ReviewHistory,
  type FollowUpProps,
} from "@/components/review-follow-up"

type ReviewProps = {
  file: Submission
  onVerify: (entry: Verification) => void
  operator: StaffSession
  decision?: Decision | null
  onDecided: (decision: Decision) => void
} & Pick<FollowUpProps, "role" | "onSaved">

function downloadSource(file: File) {
  const url = URL.createObjectURL(
    new Blob([file], { type: "application/octet-stream" })
  )
  const link = document.createElement("a")
  link.download = file.name
  link.href = url
  link.click()
  setTimeout(() => URL.revokeObjectURL(url), 30000)
}

function Documents({ files }: { files: CaseDocument[] }) {
  const [error, setError] = useState("")
  return (
    <ul className="divide-y">
      {error && (
        <li role="alert" className="text-destructive">
          {error}
        </li>
      )}
      {files.map((doc) => {
        const title = doc.title
        const filename = "url" in doc ? doc.url.split("/").pop()! : doc.filename
        const Icon = filename.toLowerCase().endsWith("xlsx")
          ? FileSpreadsheet
          : filename.toLowerCase().endsWith("txt")
            ? Mail
            : FileText
        return (
          <li
            key={("documentId" in doc && doc.documentId) || filename}
            className="flex items-center gap-3 py-3"
          >
            <Icon className="size-5 text-muted-foreground" />
            <div className="min-w-0 flex-1">
              <p className="font-medium">{title}</p>
              <p className="truncate text-xs text-muted-foreground">
                {filename}
                {"source" in doc ? " · " + doc.source : ""}
              </p>
            </div>
            {"filename" in doc ? (
              <Button
                variant="outline"
                size="sm"
                onClick={async () => {
                  setError("")
                  try {
                    downloadSource(
                      doc.file ??
                        (await getDocument(doc.documentId ?? "", filename))
                    )
                  } catch {
                    setError(
                      "Could not retrieve this file. Check your session and try again."
                    )
                  }
                }}
                aria-label={"Download " + filename}
              >
                Download <Download data-icon="inline-end" />
              </Button>
            ) : (
              <Button
                variant="outline"
                size="sm"
                nativeButton={false}
                render={
                  <a href={doc.url} target="_blank" rel="noopener noreferrer" />
                }
                aria-label={"Open " + title}
              >
                Open <ExternalLink data-icon="inline-end" />
              </Button>
            )}
          </li>
        )
      })}
    </ul>
  )
}

function VerifyReply({
  file,
  onVerify,
}: Pick<ReviewProps, "file" | "onVerify">) {
  const [open, setOpen] = useState(false)
  const [reason, setReason] = useState("")
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger render={<Button />}>
        <MailOpen data-icon="inline-start" />
        Review sample reply
      </DialogTrigger>
      <DialogContent className="max-h-[92dvh] overflow-y-auto sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>Verify broker evidence</DialogTitle>
          <DialogDescription>
            {file.id} · Sample reply from Jordan Lee
          </DialogDescription>
        </DialogHeader>
        <div>
          <blockquote className="rounded-lg bg-muted p-4 leading-relaxed">
            {file.reply?.body}
          </blockquote>
          <Documents files={file.replyFiles} />
        </div>
        <form
          className="flex flex-col gap-5"
          onSubmit={(event) => {
            event.preventDefault()
            if (!reason.trim()) return
            setOpen(false)
            onVerify({
              reason: reason.trim(),
              verifiedAt: new Date().toISOString(),
            })
          }}
        >
          <FieldGroup>
            <Field>
              <FieldLabel htmlFor="verification">
                What did you verify?
              </FieldLabel>
              <Textarea
                id="verification"
                value={reason}
                onChange={(e) => setReason(e.target.value)}
                required
                maxLength={800}
                placeholder="Record the source and the correction you checked."
              />
            </Field>
          </FieldGroup>
          <p className="text-xs leading-relaxed text-muted-foreground">
            {file.reply?.confirmedUSD
              ? "Use the confirmed " +
                usd(file.reply.confirmedUSD) +
                " schedule total"
              : "Accept the attached zero-claim report"}{" "}
            and recheck the guide. This demo resets on refresh.
          </p>
          <DialogFooter>
            <DialogClose render={<Button variant="outline" type="button" />}>
              Cancel
            </DialogClose>
            <Button type="submit" disabled={!reason.trim()}>
              Verify and recheck
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}

function Facts({ file }: { file: Submission }) {
  const facts = [
    ["Coverage", file.coverage],
    ["Effective date", file.effectiveDate || "Unknown"],
    [
      "Annual revenue",
      file.revenueUSD === null ? "Unknown" : usd(file.revenueUSD),
    ],
    ...(file.coverage !== "Property"
      ? [
          [
            "GL per occurrence",
            file.glUSD === null ? "Unknown" : usd(file.glUSD),
          ],
        ]
      : []),
    [
      "Reported claims",
      file.claimCount ?? "Report missing",
      "Loss history · p. 1",
    ],
    ...(file.lossPeriod
      ? [
          [
            "Loss period",
            file.lossPeriod.from + " – " + file.lossPeriod.through,
            "Loss history · p. 1",
          ],
          [
            "Report issued",
            file.lossPeriod.issued || "Unknown",
            "Loss history · p. 1",
          ],
        ]
      : []),
    ...(file.result.authority
      ? [
          [
            "Minimum quote authority",
            {
              cuo: "Chief Underwriting Officer",
              senior: "Senior underwriter",
              underwriter: "Underwriter",
            }[file.result.authority],
            "Subject to guide checks",
          ],
        ]
      : []),
    ...(file.result.propertyUSD !== null
      ? [
          [
            "Property value",
            usd(file.result.propertyUSD),
            file.verified
              ? "Confirmed broker reply"
              : file.imported?.remote && file.confirmation
                ? "Broker confirmation · " + file.confirmation.locator
                : "Schedule · " + file.scheduleSource,
          ],
        ]
      : []),
  ]
  return (
    <dl className="grid grid-cols-2 gap-x-4 gap-y-4 tabular-nums">
      {facts.map(([term, value, source]) => (
        <div key={term}>
          <dt className="text-xs text-muted-foreground">{term}</dt>
          <dd className="mt-1 font-medium">
            {value}
            <span className="block text-xs font-normal text-muted-foreground">
              {source ?? "Application · p. 1"}
            </span>
          </dd>
        </div>
      ))}
    </dl>
  )
}

function Review({
  file,
  decision,
}: {
  file: Submission
  decision?: Decision | null
}) {
  const { applicationUSD, scheduleUSD, result } = file
  const conflict =
    applicationUSD !== null &&
    scheduleUSD !== null &&
    applicationUSD !== scheduleUSD
  const summary =
    file.imported && file.held
      ? file.imported.messages.join(" ")
      : result.issues.includes("VALUE_CONFLICT") && conflict
        ? "The two sources differ by " +
          usd(Math.abs(applicationUSD - scheduleUSD)) +
          ". Confirm the correct amount with the broker."
        : result.issues.includes("MISSING_LOSS_RUNS")
          ? "The broker is waiting for the prior carrier’s report. Keep this file on hold until the report arrives."
          : result.finding === "SENIOR_REVIEW"
            ? "The property total exceeds $10M. Only a senior underwriter or the Chief Underwriting Officer may quote."
            : result.finding === "CUO_REVIEW"
              ? "Above $50M, only the Chief Underwriting Officer may quote."
              : result.finding === "REFERRAL_REQUIRED"
                ? "A guide exception requires a human referral. No referral has been made."
                : "All required evidence is present. The requested limits are within the demo guide."
  return (
    <div className="flex flex-col gap-5">
      {!decision && (
        <Alert role="status">
          {file.held ? <CircleAlert /> : <ClipboardCheck />}
          <AlertTitle>{file.action}</AlertTitle>
          <AlertDescription>{summary}</AlertDescription>
        </Alert>
      )}
      {conflict && (
        <div className="flex flex-col gap-2">
          <h3 className="font-semibold">Original property values</h3>
          <dl className="divide-y rounded-lg border px-3 tabular-nums">
            <div className="flex flex-wrap justify-between gap-1 py-3">
              <dt>Application · p. 1</dt>
              <dd className="font-medium">{usd(applicationUSD)}</dd>
            </div>
            <div className="flex flex-wrap justify-between gap-1 py-3">
              <dt>Schedule · {file.scheduleSource}</dt>
              <dd className="font-medium">{usd(scheduleUSD)}</dd>
            </div>
          </dl>
        </div>
      )}
      {file.imported &&
        !conflict &&
        file.held &&
        (applicationUSD !== null || scheduleUSD !== null) && (
          <div>
            <h3 className="font-semibold">Property evidence</h3>
            <p>
              Application ·{" "}
              {applicationUSD === null ? "Missing" : usd(applicationUSD)}
            </p>
            <p>
              Schedule · {scheduleUSD === null ? "Missing" : usd(scheduleUSD)}
            </p>
          </div>
        )}
      <Facts file={file} />
      <Separator />
      <section className="flex flex-col gap-3">
        <h3 className="font-semibold">Appetite checks</h3>
        {result.ruleIds.map((id) => (
          <div key={id} className="flex items-start gap-3">
            <Badge variant="outline">{id}</Badge>
            <span className="leading-relaxed text-muted-foreground">
              {guide.rules[id]}
            </span>
          </div>
        ))}
      </section>
    </div>
  )
}

export function SubmissionReview({
  file,
  onVerify,
  role,
  onSaved,
  onDecided,
  operator,
  decision,
}: ReviewProps) {
  const remote = file.imported?.remote
  const confirmation = file.imported ? file.confirmation : undefined
  const files: CaseDocument[] = file.verified
    ? [...file.files, ...file.replyFiles]
    : [...file.files]
  if (confirmation && remote)
    files.push({
      title: "Broker confirmation",
      filename: confirmation.filename,
      source: confirmation.locator,
      documentId: remote.docs[confirmation.evidenceId],
    })
  return (
    <SheetContent className="gap-0 data-[side=right]:w-full data-[side=right]:sm:max-w-xl">
      <SheetHeader className="gap-2 p-5 pr-14 sm:p-6 sm:pr-14">
        <div className="flex flex-wrap items-center gap-3">
          <span className="font-mono text-xs text-muted-foreground">
            {file.id}
          </span>
          <CaseStatus held={file.held} decision={decision} />
          {remote && (
            <Badge variant="outline">Revision {remote.revision}</Badge>
          )}
        </div>
        <SheetTitle className="wrap-anywhere">{file.name}</SheetTitle>
        <SheetDescription>
          {file.industry || "Operations unknown"} ·{" "}
          {file.imported
            ? file.sender || "Broker unknown"
            : "Summit Insurance Brokers"}
        </SheetDescription>
      </SheetHeader>
      <Tabs defaultValue="review" className="min-h-0 flex-1 gap-0">
        <TabsList variant="line" className="mx-4 shrink-0">
          <TabsTrigger value="review">Review</TabsTrigger>
          {file.imported?.remote && (
            <TabsTrigger value="agent">Agent</TabsTrigger>
          )}
          <TabsTrigger value="files">Files ({files.length})</TabsTrigger>
          <TabsTrigger value="history">History</TabsTrigger>
        </TabsList>
        <Separator />
        <TabsContent value="review" className="overflow-y-auto p-5 sm:p-6">
          {decision && (
            <div className="mb-4">
              <DecisionSummary decision={decision} />
            </div>
          )}
          {remote && remote.revision > 1 && (
            <Alert className="mb-4">
              <ClipboardCheck />
              <AlertTitle>
                Evidence rechecked · Revision {remote.revision}
              </AlertTitle>
              <AlertDescription>
                {remote.history[0]?.source} · {remote.history[0]?.reason}
              </AlertDescription>
            </Alert>
          )}
          <Review file={file} decision={decision} />
        </TabsContent>
        {file.imported?.remote && (
          <TabsContent value="agent" className="overflow-y-auto p-5 sm:p-6">
            <ReviewAgents
              remote={file.imported.remote}
              role={role}
              onSaved={onSaved}
            />
          </TabsContent>
        )}
        <TabsContent value="files" className="overflow-y-auto p-5 sm:p-6">
          <h3 className="font-semibold">Source documents</h3>
          <Documents files={files} />
          {!!remote?.archived.length && (
            <section className="mt-5">
              <h3 className="font-semibold">Earlier documents</h3>
              <Documents files={remote.archived} />
            </section>
          )}
        </TabsContent>
        <TabsContent value="history" className="overflow-y-auto p-5 sm:p-6">
          <ol className="flex flex-col gap-5 leading-relaxed">
            {remote?.history.length ? (
              <>
                <li>
                  Broker reference · {file.imported?.reference || "Missing"}
                </li>
                <ReviewHistory history={remote.history} />
              </>
            ) : file.imported ? (
              <li>
                <h3 className="font-semibold">
                  Imported by {file.imported.remote?.author ?? assistant.name}
                </h3>
                <p className="text-muted-foreground">
                  {new Date(file.imported.receivedAt).toLocaleString()} ·{" "}
                  {file.files.length} files{" "}
                  {file.imported.reference && "· " + file.imported.reference}
                </p>
                <p>Checked using the demo document templates.</p>
              </li>
            ) : (
              <li>
                <h3 className="font-semibold">Received from Jordan Lee</h3>
                <p className="text-muted-foreground">
                  {file.files.length} files including the broker email · Summit
                  Insurance Brokers
                </p>
              </li>
            )}
            {file.verified && (
              <li>
                <h3 className="font-semibold">
                  Broker evidence verified by {assistant.name}
                </h3>
                <p className="text-muted-foreground">
                  {new Date(file.verified.verifiedAt).toLocaleString()} ·
                  reply.txt
                </p>
                <p className="mt-2 break-words whitespace-pre-wrap">
                  {file.verified.reason}
                </p>
              </li>
            )}
            <li>
              <h3 className="font-semibold">
                Guide {file.result.guideVersion} ·{" "}
                {file.result.ruleIds.join(", ")}
              </h3>
              <p className="text-muted-foreground">
                {decision
                  ? "Guide result · " + file.result.finding.replaceAll("_", " ")
                  : file.action}
              </p>
            </li>
            {decision ? (
              <li>
                <DecisionSummary decision={decision} />
              </li>
            ) : (
              <li>
                <h3 className="font-semibold">
                  No underwriting decision recorded
                </h3>
                <p className="text-muted-foreground">
                  {file.imported?.remote
                    ? "The original documents and review are saved in the shared inbox."
                    : "This demo history lasts until you refresh the page."}
                </p>
              </li>
            )}
          </ol>
        </TabsContent>
      </Tabs>
      <SheetFooter className="shrink-0 border-t p-5 sm:p-6">
        {decision && outcome(decision)?.action !== "refer" ? (
          <p className="text-sm text-muted-foreground" role="status">
            Decision recorded · Read-only review
          </p>
        ) : isUnderwriter(role) ? (
          <DecisionControls
            file={file}
            operator={operator}
            decision={decision}
            onDecided={onDecided}
          />
        ) : decision ? (
          <p className="text-sm text-muted-foreground">
            Awaiting independent underwriting review.
          </p>
        ) : role === "assistant" && file.held && file.reply ? (
          <VerifyReply file={file} onVerify={onVerify} />
        ) : (
          <p className="text-sm text-muted-foreground">
            {file.held
              ? "On hold for an assistant to check the evidence."
              : "Awaiting a human underwriter’s decision."}
          </p>
        )}
        {remote && !remote.decision && (
          <CorrectEvidence remote={remote} role={role} onSaved={onSaved} />
        )}
        <SheetClose render={<Button variant="outline" />}>
          Back to inbox
        </SheetClose>
      </SheetFooter>
    </SheetContent>
  )
}
