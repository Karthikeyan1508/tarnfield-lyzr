"use client"

import { useRef, useState } from "react"
import {
  CircleAlert,
  ClipboardCheck,
  ClipboardList,
  Files,
  History,
  ScanText,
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
import {
  isUnderwriter,
  outcome,
  roleTitles,
  type Decision,
} from "@/lib/decisions"
import { CaseOwner } from "@/components/case-owner"
import { ReviewAgents, FlowHistory } from "@/components/review-agents"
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
  initialTab?: "agent" | "history" | "review"
  file: Submission
  onVerify: (entry: Verification) => void
  operator: StaffSession
  expired: boolean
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
    <ul className="mt-3 min-w-0 divide-y">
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
            className="flex min-w-0 items-center gap-3 py-4 sm:gap-4"
          >
            <span className="grid size-9 shrink-0 place-items-center rounded-lg bg-muted">
              <Icon className="size-4 text-muted-foreground" />
            </span>
            <div className="min-w-0 flex-1">
              <p className="text-base font-medium wrap-anywhere">{title}</p>
              <p className="mt-1 text-[0.8125rem] leading-relaxed wrap-anywhere text-muted-foreground">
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

const reportDate = new Intl.DateTimeFormat("en-US", {
  month: "short",
  day: "numeric",
  year: "numeric",
  timeZone: "UTC",
})

function readableDate(date?: string) {
  if (!date) return "Unknown"
  const parsed = new Date(date + "T00:00:00Z")
  return Number.isFinite(parsed.getTime()) ? reportDate.format(parsed) : date
}

function Broker({ file }: { file: Submission }) {
  const sender = file.sender.trim()
  const match = sender.match(/^([^<>]*)<([^<>]+)>$/)
  const email =
    match?.[2].trim() ?? (/^[^<>\s]+@[^<>\s]+$/.test(sender) ? sender : "")
  const name = match?.[1].trim() ?? (email ? "" : sender)
  return (
    <div className="flex min-w-0 flex-col gap-1.5 text-sm wrap-anywhere md:border-l md:pl-6">
      <p className="flex flex-wrap items-baseline gap-x-2 gap-y-1">
        <span className="text-muted-foreground">Broker</span>
        {name && <span className="font-semibold">{name}</span>}
        {!name && !email && <span>Unknown</span>}
      </p>
      {email && (
        <p className="flex items-start gap-2 text-muted-foreground">
          <Mail aria-hidden className="mt-0.5 size-4 shrink-0" />
          <span className="min-w-0">{email}</span>
        </p>
      )}
      {!file.imported && (
        <p className="text-muted-foreground">Summit Insurance Brokers</p>
      )}
    </div>
  )
}

function Fact({
  label,
  value,
  source,
}: {
  label: string
  value: string | number
  source?: string
}) {
  return (
    <div className="flex min-w-0 flex-col gap-1.5 wrap-anywhere">
      <dt className="text-sm text-muted-foreground">{label}</dt>
      <dd className="text-base font-semibold tracking-tight tabular-nums">
        {value}
      </dd>
      {source && (
        <dd className="text-xs leading-relaxed text-muted-foreground">
          {source}
        </dd>
      )}
    </div>
  )
}

function Facts({ file }: { file: Submission }) {
  const { result, lossPeriod } = file
  const propertySource = file.verified
    ? "Confirmed broker reply"
    : file.imported?.remote && file.confirmation
      ? "Broker confirmation · " + file.confirmation.locator
      : "Schedule · " + file.scheduleSource
  return (
    <>
      <section>
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h3 className="font-heading text-lg font-semibold tracking-tight">
            Coverage
          </h3>
          <span className="text-xs text-muted-foreground">
            Application · p. 1
          </span>
        </div>
        <dl className="mt-5 grid grid-cols-1 gap-x-6 gap-y-6 min-[400px]:grid-cols-2 sm:grid-cols-3">
          <Fact label="Requested lines" value={file.coverage} />
          <Fact
            label="Effective date"
            value={file.effectiveDate || "Unknown"}
          />
          <Fact
            label="Annual revenue"
            value={file.revenueUSD === null ? "Unknown" : usd(file.revenueUSD)}
          />
          {result.propertyUSD !== null && (
            <Fact
              label="Property value"
              value={usd(result.propertyUSD)}
              source={propertySource}
            />
          )}
          {file.coverage !== "Property" && (
            <Fact
              label="GL per occurrence"
              value={file.glUSD === null ? "Unknown" : usd(file.glUSD)}
            />
          )}
          {result.authority && isUnderwriter(result.authority) && (
            <Fact
              label="Minimum quote authority"
              value={roleTitles[result.authority]}
              source="Subject to guide checks"
            />
          )}
        </dl>
      </section>
      <Separator />
      <section>
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h3 className="font-heading text-lg font-semibold tracking-tight">
            Loss history
          </h3>
          {lossPeriod && (
            <span className="text-xs text-muted-foreground">
              Loss history · p. 1
            </span>
          )}
        </div>
        <dl className="mt-5 grid grid-cols-1 gap-x-6 gap-y-5 min-[420px]:grid-cols-2 sm:grid-cols-[1fr_1.8fr_1fr]">
          <Fact
            label="Reported claims"
            value={file.claimCount ?? "Report missing"}
          />
          {lossPeriod && (
            <>
              <Fact
                label="Loss period"
                value={
                  readableDate(lossPeriod.from) +
                  " – " +
                  readableDate(lossPeriod.through)
                }
              />
              <Fact
                label="Report issued"
                value={readableDate(lossPeriod.issued)}
              />
            </>
          )}
        </dl>
      </section>
    </>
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
                ? "An underwriter must refer this exception for independent review. See the applicable guide checks below."
                : "All required evidence is present. The requested limits are within the demo guide."
  return (
    <div className="flex flex-col gap-8">
      {!decision && (
        <Alert
          role="status"
          className="gap-y-1 rounded-lg border-0 px-4 py-3.5"
          variant={file.held || result.requiresReferral ? "attention" : "ready"}
        >
          {file.held || result.requiresReferral ? (
            <CircleAlert />
          ) : (
            <ClipboardCheck />
          )}
          <AlertTitle className="leading-5 text-foreground">
            {file.action}
          </AlertTitle>
          <AlertDescription className="leading-5">{summary}</AlertDescription>
        </Alert>
      )}
      {conflict && (
        <section>
          <h3 className="font-heading text-lg font-semibold tracking-tight">
            Original property values
          </h3>
          <dl className="mt-4 grid divide-y rounded-xl bg-muted/60 px-5 py-1 tabular-nums min-[480px]:grid-cols-2 min-[480px]:divide-x min-[480px]:divide-y-0 min-[480px]:px-0 min-[480px]:py-5">
            <div className="flex min-w-0 flex-col gap-2 py-4 min-[480px]:px-6 min-[480px]:py-0">
              <dt className="text-sm text-muted-foreground">
                Application · p. 1
              </dt>
              <dd className="text-2xl font-semibold tracking-tight wrap-anywhere">
                {usd(applicationUSD)}
              </dd>
            </div>
            <div className="flex min-w-0 flex-col gap-2 py-4 min-[480px]:px-6 min-[480px]:py-0">
              <dt className="text-sm wrap-anywhere text-muted-foreground">
                Schedule · {file.scheduleSource}
              </dt>
              <dd className="text-2xl font-semibold tracking-tight wrap-anywhere">
                {usd(scheduleUSD)}
              </dd>
            </div>
          </dl>
        </section>
      )}
      {file.imported &&
        !conflict &&
        file.held &&
        (applicationUSD !== null || scheduleUSD !== null) && (
          <div>
            <h3 className="font-heading text-lg font-semibold tracking-tight">
              Property evidence
            </h3>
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
        <h3 className="font-heading text-lg font-semibold tracking-tight">
          Appetite checks
        </h3>
        {result.ruleIds.map((id) => (
          <div key={id} className="flex items-start gap-4 py-1">
            <Badge variant="outline">{id}</Badge>
            <span className="text-[0.9375rem] leading-relaxed text-muted-foreground">
              {guide.rules[id]}
            </span>
          </div>
        ))}
      </section>
    </div>
  )
}

export function SubmissionReview({
  initialTab = "review",
  file,
  onVerify,
  role,
  onSaved,
  onDecided,
  operator,
  decision,
  expired,
}: ReviewProps) {
  const scrollArea = useRef<HTMLDivElement>(null)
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
    <SheetContent className="gap-0 overflow-hidden data-[side=right]:h-dvh data-[side=right]:w-full data-[side=right]:sm:max-w-[52rem]">
      <SheetHeader className="shrink-0 px-5 py-4 pr-16 sm:px-9 sm:py-5 sm:pr-20">
        <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
          <span className="text-sm font-medium tabular-nums">{file.id}</span>
          <CaseStatus held={file.held} decision={decision} expired={expired} />
          {remote && (
            <>
              <Badge variant="outline">Revision {remote.revision}</Badge>
              <Button
                size="sm"
                variant="outline"
                nativeButton={false}
                render={
                  <a
                    href={"/report#" + remote.reviewId}
                    target="_blank"
                    rel="noopener noreferrer"
                  />
                }
              >
                View report
              </Button>
            </>
          )}
        </div>
      </SheetHeader>
      <div
        ref={scrollArea}
        className="min-h-0 flex-1 scroll-pt-12 overflow-y-auto overscroll-contain"
      >
        <div className="grid min-w-0 items-center gap-4 px-5 pt-3 pb-6 sm:gap-6 sm:px-9 sm:pt-2 sm:pb-5 md:grid-cols-[minmax(0,1fr)_minmax(14rem,34%)]">
          <div className="flex min-w-0 flex-col gap-2">
            <SheetTitle className="text-pretty">{file.name}</SheetTitle>
            <SheetDescription>
              {file.industry || "Operations unknown"}
              {file.imported?.reference && (
                <span className="block text-sm tabular-nums">
                  Broker reference · {file.imported.reference}
                </span>
              )}
            </SheetDescription>
          </div>
          <Broker file={file} />
        </div>
        <Tabs
          defaultValue={initialTab}
          className="gap-0"
          onValueChange={() => scrollArea.current?.scrollTo({ top: 0 })}
        >
          <div className="sticky top-0 z-10 border-b bg-popover px-2 sm:px-7">
            <TabsList
              variant="line"
              aria-label="Case details"
              className="w-full justify-start gap-0 overflow-x-auto sm:gap-4"
            >
              <TabsTrigger className="sm:flex-none" value="review">
                <ClipboardList className="hidden sm:inline" />
                Review
              </TabsTrigger>
              {file.imported?.remote && (
                <TabsTrigger className="sm:flex-none" value="agent">
                  <ScanText className="hidden sm:inline" />
                  Agent
                </TabsTrigger>
              )}
              <TabsTrigger className="sm:flex-none" value="files">
                <Files className="hidden sm:inline" />
                Files ({files.length})
              </TabsTrigger>
              <TabsTrigger className="sm:flex-none" value="history">
                <History className="hidden sm:inline" />
                History
              </TabsTrigger>
            </TabsList>
          </div>
          <TabsContent
            value="review"
            className="min-w-0 px-5 py-6 sm:px-9 sm:py-8"
          >
            {remote && !remote.decision && (
              <CaseOwner
                key={remote.reviewId}
                name={file.name}
                remote={remote}
                operator={operator}
                onSaved={onSaved}
              />
            )}
            {expired && (
              <Alert variant="attention" className="mb-6">
                <CircleAlert />
                <AlertTitle>Resolution paused</AlertTitle>
                <AlertDescription>
                  The report issued {readableDate(file.lossPeriod?.issued)} is
                  over 90 days old. An assistant must verify a new loss history
                  PDF before this referral can be resolved. The assignment stays
                  in place.
                </AlertDescription>
              </Alert>
            )}
            {decision && (
              <div className="mb-8 flex flex-col gap-8">
                <DecisionSummary decision={decision} />
                <Separator />
              </div>
            )}
            {remote && remote.revision > 1 && (
              <Alert className="mb-6">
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
            <TabsContent
              value="agent"
              className="min-w-0 px-5 py-6 sm:px-9 sm:py-8"
            >
              <ReviewAgents
                remote={file.imported.remote}
                role={role}
                onSaved={onSaved}
              />
            </TabsContent>
          )}
          <TabsContent
            value="files"
            className="min-w-0 px-5 py-6 sm:px-9 sm:py-8"
          >
            <h3 className="font-heading text-lg font-semibold tracking-tight">
              Source documents
            </h3>
            <Documents files={files} />
            {!!remote?.archived.length && (
              <section className="mt-9">
                <h3 className="font-heading text-lg font-semibold tracking-tight">
                  Earlier documents
                </h3>
                <Documents files={remote.archived} />
              </section>
            )}
          </TabsContent>
          <TabsContent
            value="history"
            className="min-w-0 px-5 py-6 sm:px-9 sm:py-8"
          >
            <ol className="flex flex-col divide-y leading-relaxed wrap-anywhere [&>li]:py-6 [&>li:first-child]:pt-0 [&>li:last-child]:pb-0 [&>li>h3+p]:mt-1.5">
              {remote?.assignments?.toReversed().map((entry) => (
                <li key={entry.id}>
                  <p className="font-medium">
                    {entry.owner
                      ? "Assigned to " + entry.owner
                      : "Returned to unassigned"}
                  </p>
                  <p className="mt-1 text-xs text-muted-foreground">
                    {entry.actor} · Revision {entry.revision} ·{" "}
                    {new Date(entry.at).toLocaleString()}
                  </p>
                  <p className="mt-2 whitespace-pre-wrap">{entry.reason}</p>
                </li>
              ))}
              {remote?.history.length ? (
                <>
                  <li>
                    Broker reference · {file.imported?.reference || "Missing"}
                  </li>
                  <FlowHistory
                    key={remote.reviewId}
                    reviewId={remote.reviewId}
                  />
                  <ReviewHistory history={remote.history} />
                </>
              ) : file.imported ? (
                <li>
                  <h3 className="font-heading text-lg font-semibold tracking-tight">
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
                  <h3 className="font-heading text-lg font-semibold tracking-tight">
                    Received from Jordan Lee
                  </h3>
                  <p className="text-muted-foreground">
                    {file.files.length} files including the broker email ·
                    Summit Insurance Brokers
                  </p>
                </li>
              )}
              {file.verified && (
                <li>
                  <h3 className="font-heading text-lg font-semibold tracking-tight">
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
                <h3 className="font-heading text-lg font-semibold tracking-tight">
                  Guide {file.result.guideVersion} ·{" "}
                  {file.result.ruleIds.join(", ")}
                </h3>
                <p className="text-muted-foreground">
                  {decision
                    ? "Guide result · " +
                      file.result.finding.replaceAll("_", " ")
                    : file.action}
                </p>
              </li>
              {decision ? (
                <li>
                  <DecisionSummary decision={decision} />
                </li>
              ) : (
                <li>
                  <h3 className="font-heading text-lg font-semibold tracking-tight">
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
      </div>
      <SheetFooter className="max-h-[40dvh] shrink-0 gap-2 overflow-y-auto border-t bg-muted/30 px-5 py-3 sm:flex-row sm:flex-wrap sm:items-center sm:gap-4 sm:px-9 sm:py-5">
        <div className="flex min-w-0 flex-col gap-3 text-pretty sm:flex-1">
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
              {expired
                ? "A current loss report is required."
                : "Awaiting independent underwriting review."}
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
        </div>
        {remote && (!remote.decision || expired) && (
          <CorrectEvidence
            remote={remote}
            applicant={file.name}
            reference={file.imported?.reference}
            role={role}
            onSaved={onSaved}
          />
        )}
        <SheetClose render={<Button variant="ghost" />}>
          Back to inbox
        </SheetClose>
      </SheetFooter>
    </SheetContent>
  )
}
