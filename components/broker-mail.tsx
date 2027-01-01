"use client"

import { useEffect, useState, type ReactNode } from "react"
import {
  Inbox,
  MailPlus,
  RefreshCw,
  Download,
  ArrowUpRight,
  MailCheck,
} from "lucide-react"
import { GmailPanel } from "@/components/gmail-panel"
import { Button } from "@/components/ui/button"
import { Badge } from "@/components/ui/badge"
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from "@/components/ui/dialog"
import {
  Field,
  FieldGroup,
  FieldLabel,
  FieldDescription,
} from "@/components/ui/field"
import { Input } from "@/components/ui/input"
import { Textarea } from "@/components/ui/textarea"
import { Alert, AlertTitle, AlertDescription } from "@/components/ui/alert"
import { Tabs, TabsList, TabsTrigger, TabsContent } from "@/components/ui/tabs"
import {
  Empty,
  EmptyHeader,
  EmptyMedia,
  EmptyDescription,
  EmptyTitle,
} from "@/components/ui/empty"
import { Card, CardContent } from "@/components/ui/card"
import { Preview } from "@/components/review-follow-up"
import {
  gmailAction,
  mailList,
  workflowCase,
  inspectEmail,
  receiveEmail,
  pilotSend,
  previewEmail,
  saveEmail,
  sourceMail,
} from "@/lib/workspace-client"
import {
  type MailItem,
  type MailPreview,
  type Inspection,
  type GmailStatus,
  mailAddress,
  brokerAddress,
} from "@/lib/mail"
import type { Imported } from "@/lib/intake/model"

const labels = {
  accepted: "Accepted by Gmail",
  uncertain: "Check Gmail Sent",
  received: "Needs review",
  applied: "Evidence saved",
  approved: "Approved",
  simulated: "Pilot outbox",
  closed: "Review closed",
}
const groups = { inbox: "Received", outbox: "Outgoing", history: "History" }
const empty = {
  inbox:
    "Import a synthetic broker email to check its reference and attachments.",
  outbox:
    "Human-approved drafts appear here for a separate release confirmation.",
  history:
    "Filed evidence, closed approvals and outgoing activity appear here.",
}
function inGroup(item: MailItem, tab: string) {
  return tab === "inbox"
    ? item.status === "received"
    : tab === "outbox"
      ? item.status === "approved"
      : !["received", "approved"].includes(item.status)
}
type Props = {
  admin: boolean
  role: string
  children: ReactNode
  open: (record: Imported) => void
  reviewing: boolean
}
const failure = (err: unknown) =>
  err instanceof Error
    ? err.message
    : "Could not confirm the result. Refresh Broker mail."
export default function BrokerMail({
  admin,
  role,
  children,
  open,
  reviewing,
}: Props) {
  const [gmail, setGmail] = useState<GmailStatus>()
  const [confirmSend, setConfirmSend] = useState(false)
  const [mailText, setMailText] = useState("")
  const [rows, setRows] = useState<MailItem[]>()
  const [refresh, setRefresh] = useState(0)
  const [loadError, setLoadError] = useState("")
  const [dialog, setDialog] = useState<MailItem | "new">()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState("")
  const [notice, setNotice] = useState("")
  const [reason, setReason] = useState("")
  const [file, setFile] = useState<File>()
  const [inspection, setInspection] = useState<Inspection>()
  const [preview, setPreview] = useState<MailPreview>()
  const [tab, setTab] = useState("inbox")
  const [search, setSearch] = useState("")
  useEffect(() => {
    if (reviewing) return
    let active = true
    Promise.all([mailList(), gmailAction("status")])
      .then(([data, connection]) => {
        if (active) setGmail(connection)
        if (active) {
          setRows(data)
          setLoadError("")
        }
      })
      .catch((e) => {
        if (active) setLoadError(failure(e))
      })
    return () => {
      active = false
    }
  }, [refresh, reviewing])
  function select(value?: MailItem | "new") {
    setError("")
    setFile(undefined)
    setInspection(undefined)
    setMailText("")
    setConfirmSend(false)
    setReason("")
    setPreview(undefined)
    setDialog(value)
  }
  function done(message: string, next: string) {
    select()
    setTab(next)
    setSearch("")
    setNotice(message)
    setRefresh((n) => n + 1)
  }
  async function act(fn: () => Promise<void>) {
    if (busy) return
    setError("")
    setBusy(true)
    try {
      await fn()
    } catch (e) {
      setError(failure(e))
    } finally {
      setBusy(false)
    }
  }
  const item = dialog === "new" ? undefined : dialog
  const recipient = item ? brokerAddress(item.address) : ""
  const liveRecipient =
    item?.eligible && !recipient && gmail?.delivery
      ? mailAddress(item.address)
      : ""
  const incoming = item && ["received", "applied"].includes(item.status)
  const process = role === "assistant" && item?.status === "received"
  const release = role !== "compliance" && item?.status === "approved"
  return (
    <div className="flex min-w-0 flex-col gap-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="flex flex-col gap-2">
          <h1 className="font-heading text-3xl font-semibold tracking-tight">
            Broker mail
          </h1>
          <p className="text-sm text-muted-foreground">
            {gmail?.delivery
              ? "Synthetic pilot · Gmail restricted to approved test addresses"
              : "Synthetic pilot · External delivery is off"}
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          {children}
          <Button
            size="sm"
            variant="outline"
            onClick={() => {
              setNotice("")
              setRefresh((n) => n + 1)
            }}
          >
            <RefreshCw data-icon="inline-start" />
            Refresh
          </Button>
          {role === "assistant" && (
            <Button size="sm" onClick={() => select("new")}>
              <MailPlus data-icon="inline-start" />
              Import email
            </Button>
          )}
        </div>
      </div>
      <GmailPanel
        admin={admin}
        assistant={role === "assistant"}
        status={gmail}
        refresh={() => setRefresh((n) => n + 1)}
      />
      {loadError && (
        <Alert variant="destructive">
          <AlertTitle>{loadError}</AlertTitle>
        </Alert>
      )}
      {notice && (
        <Alert>
          <MailCheck />
          <AlertTitle>{notice}</AlertTitle>
        </Alert>
      )}
      <Tabs
        value={tab}
        onValueChange={(v) => {
          setTab(String(v))
          setNotice("")
        }}
        className="gap-4"
      >
        <div className="flex flex-wrap items-center justify-between gap-3">
          <TabsList className="grid! h-10! w-full grid-cols-3 sm:w-fit">
            {Object.entries(groups).map(([key, label]) => (
              <TabsTrigger className="justify-center!" key={key} value={key}>
                {label}
              </TabsTrigger>
            ))}
          </TabsList>
          <Input
            className="sm:max-w-72"
            type="search"
            aria-label="Search mail"
            placeholder="Search broker or reference"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
        </div>
        {Object.entries(empty).map(([key, hint]) => {
          const filtered = rows?.filter(
            (r) =>
              inGroup(r, key) &&
              [r.subject, r.reference, r.address, "IN-" + r.number]
                .join(" ")
                .toLowerCase()
                .includes(search.trim().toLowerCase())
          )
          return (
            <TabsContent key={key} value={key}>
              {!filtered ? (
                !loadError && <p role="status">Loading mail…</p>
              ) : !filtered.length ? (
                <Empty className="border">
                  <EmptyHeader>
                    <EmptyMedia variant="icon">
                      <Inbox />
                    </EmptyMedia>
                    <EmptyTitle>
                      {search
                        ? "No matching messages"
                        : key === "inbox"
                          ? "No mail awaiting review"
                          : key === "outbox"
                            ? "No approved drafts waiting"
                            : "No communication history yet"}
                    </EmptyTitle>
                    <EmptyDescription>
                      {search
                        ? "Check the broker address or submission reference."
                        : hint}
                    </EmptyDescription>
                  </EmptyHeader>
                </Empty>
              ) : (
                <Card>
                  <CardContent>
                    <ul className="divide-y">
                      {filtered.map((row) => (
                        <li
                          key={row.id}
                          className="flex flex-wrap items-center justify-between gap-4 py-5 first:pt-0 last:pb-0"
                        >
                          <div className="flex min-w-0 flex-1 basis-56 flex-col items-start gap-2 wrap-anywhere">
                            <div className="flex flex-wrap items-center gap-2">
                              <Badge
                                variant={
                                  row.status === "received"
                                    ? "attention"
                                    : "secondary"
                                }
                              >
                                {row.gmail && row.status === "received"
                                  ? "Gmail · "
                                  : ""}
                                {labels[row.status]}
                              </Badge>
                              <span className="text-xs text-muted-foreground">
                                {row.number ? "IN-" + row.number + " · " : ""}
                                {new Date(row.at).toLocaleString()}
                              </span>
                            </div>
                            <p className="font-medium wrap-anywhere">
                              {row.subject}
                            </p>
                            <p className="text-sm text-muted-foreground">
                              {row.address}
                            </p>
                          </div>
                          <Button
                            variant="outline"
                            size="sm"
                            onClick={() => select(row)}
                          >
                            Review message
                            <ArrowUpRight data-icon="inline-end" />
                          </Button>
                        </li>
                      ))}
                    </ul>
                  </CardContent>
                </Card>
              )}
            </TabsContent>
          )
        })}
      </Tabs>
      <Dialog
        open={!!dialog}
        onOpenChange={(v) => {
          if (!v && !busy) select()
        }}
      >
        <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-xl">
          <DialogHeader>
            <DialogTitle className="wrap-anywhere">
              {item?.subject ?? "Import broker email"}
            </DialogTitle>
            <DialogDescription className="wrap-anywhere">
              {item
                ? (incoming ? "From " : "To ") +
                  item.address +
                  " · " +
                  labels[item.status]
                : "Review a synthetic .eml file before adding it to the shared mailbox."}
            </DialogDescription>
          </DialogHeader>
          {dialog === "new" && (
            <FieldGroup>
              <Field>
                <FieldLabel htmlFor="eml">Email file</FieldLabel>
                <Input
                  id="eml"
                  type="file"
                  accept=".eml,message/rfc822"
                  disabled={busy}
                  onChange={(e) => {
                    setFile(e.target.files?.[0])
                    setInspection(undefined)
                    setError("")
                  }}
                />
                <FieldDescription>
                  Up to 22 MB. Include one TF reference, a plain-text body and a
                  .example sender. Attach only PDFs or XLSX workbooks.
                </FieldDescription>
              </Field>
              {inspection && (
                <>
                  <Alert>
                    <MailCheck />
                    <AlertTitle className="wrap-anywhere">
                      {inspection.match}
                    </AlertTitle>
                    <AlertDescription>
                      {inspection.files.length
                        ? inspection.files.join(" · ")
                        : "Text reply"}
                    </AlertDescription>
                  </Alert>
                  <p className="max-h-56 overflow-y-auto text-sm leading-relaxed wrap-anywhere whitespace-pre-wrap">
                    {inspection.text}
                  </p>
                  <p className="text-sm text-muted-foreground">
                    Import stores the message privately. It does not change a
                    case or verify the sender.
                  </p>
                </>
              )}
            </FieldGroup>
          )}
          {item && (
            <>
              <div className="flex min-w-0 flex-col gap-3 text-sm wrap-anywhere">
                <p>
                  {item.actor} · {new Date(item.at).toLocaleString()}
                </p>
                {item.approvedBy && item.approvedAt && (
                  <p>
                    Approved by {item.approvedBy} ·{" "}
                    {new Date(item.approvedAt).toLocaleString()}
                  </p>
                )}
                {item.reason && <p>{item.reason}</p>}
                {item.text && (
                  <p className="rounded-lg border p-4 leading-relaxed whitespace-pre-wrap">
                    {item.text}
                  </p>
                )}
                {incoming && (
                  <>
                    <p>{item.filenames.join(" · ") || "Text reply"}</p>
                    {mailText ? (
                      <p className="max-h-60 overflow-y-auto rounded-lg border p-4 wrap-anywhere whitespace-pre-wrap">
                        {mailText}
                      </p>
                    ) : (
                      <Button
                        variant="outline"
                        size="sm"
                        disabled={busy}
                        onClick={() =>
                          act(async () =>
                            setMailText(
                              (await gmailAction("read", { id: item.id })).text
                            )
                          )
                        }
                      >
                        Read email
                      </Button>
                    )}
                    <Button
                      variant="outline"
                      disabled={busy}
                      onClick={() => act(() => sourceMail(item.id))}
                    >
                      <Download data-icon="inline-start" />
                      Original email
                    </Button>
                  </>
                )}
                {item.submission && (
                  <Button
                    disabled={busy}
                    variant="outline"
                    onClick={() =>
                      act(async () => {
                        const record = await workflowCase(item.submission!)
                        select()
                        open(record)
                      })
                    }
                  >
                    Open IN-{item.number}
                    <ArrowUpRight data-icon="inline-end" />
                  </Button>
                )}
              </div>
              {process && !preview && (
                <Field>
                  <FieldLabel htmlFor="mail-reason">
                    Verification reason
                  </FieldLabel>
                  <Textarea
                    id="mail-reason"
                    maxLength={800}
                    value={reason}
                    disabled={busy}
                    onChange={(e) => setReason(e.target.value)}
                    placeholder="How did you verify the broker and the evidence?"
                  />
                  <FieldDescription>
                    Check the original independently. A matching email address
                    alone cannot establish identity.
                  </FieldDescription>
                </Field>
              )}
              {preview && (
                <div className="flex min-w-0 flex-col gap-3">
                  <h3 className="font-medium wrap-anywhere">{preview.title}</h3>
                  {preview.correction ? (
                    <Preview data={preview.correction} />
                  ) : (
                    <p className="text-sm whitespace-pre-wrap">
                      {preview.summary}
                    </p>
                  )}
                  <p className="text-sm text-muted-foreground">
                    Saving may start the configured Lyzr workflow. A human
                    underwriter retains every decision.
                  </p>
                </div>
              )}
              {release && (
                <Alert>
                  <AlertTitle>
                    {recipient
                      ? "Confirm the approved message"
                      : liveRecipient
                        ? "Send real email to " + liveRecipient + "?"
                        : "Gmail sending unavailable"}
                  </AlertTitle>
                  <AlertDescription>
                    {recipient
                      ? "The pilot outbox records the exact approved text. No email leaves Tarnfield."
                      : liveRecipient
                        ? "This sends the approved text from " +
                          gmail?.account +
                          ". Check the recipient and content before confirming."
                        : "Check the mailbox connection, send permission and approved address list."}
                  </AlertDescription>
                </Alert>
              )}
            </>
          )}
          {error && (
            <Alert variant="destructive">
              <AlertTitle className="wrap-anywhere">{error}</AlertTitle>
            </Alert>
          )}
          <DialogFooter>
            <Button
              variant="outline"
              disabled={busy}
              onClick={() =>
                confirmSend
                  ? setConfirmSend(false)
                  : preview
                    ? setPreview(undefined)
                    : select()
              }
            >
              {preview || confirmSend ? "Back" : "Close"}
            </Button>
            {dialog === "new" && (
              <Button
                disabled={!file || busy}
                onClick={() =>
                  act(async () => {
                    if (!file) return
                    if (!inspection) setInspection(await inspectEmail(file))
                    else {
                      await receiveEmail(file)
                      done(
                        "Email received. Review the evidence before saving.",
                        "inbox"
                      )
                    }
                  })
                }
              >
                {busy
                  ? "Checking…"
                  : inspection
                    ? "Import message"
                    : "Inspect email"}
              </Button>
            )}
            {item && process && (
              <Button
                disabled={busy || !reason.trim()}
                onClick={() =>
                  act(async () => {
                    if (!preview)
                      setPreview(await previewEmail(item.id, reason))
                    else {
                      const record = await saveEmail(
                        item.id,
                        reason,
                        preview.token
                      )
                      done("Saved evidence for " + record.id, "history")
                      open(record)
                    }
                  })
                }
              >
                {busy
                  ? "Checking…"
                  : preview
                    ? "Verify and save"
                    : "Preview evidence"}
              </Button>
            )}
            {item && release && liveRecipient && (
              <Button
                disabled={busy}
                onClick={() => {
                  if (!confirmSend) {
                    setConfirmSend(true)
                    return
                  }
                  void act(async () => {
                    setConfirmSend(false)
                    await gmailAction("send", {
                      approvalId: item.id,
                      reviewId: item.review,
                      recipient: liveRecipient,
                      confirm: true,
                    })
                    done(
                      "Gmail accepted the message. Delivery to the recipient is not yet verified.",
                      "history"
                    )
                  })
                }}
              >
                {confirmSend ? "Confirm and send email" : "Review Gmail send"}
              </Button>
            )}
            {item && release && recipient && (
              <Button
                disabled={busy || !recipient}
                onClick={() =>
                  act(async () => {
                    await pilotSend(item.id, item.review!, recipient)
                    done(
                      "Recorded in the pilot outbox. No external email was sent.",
                      "history"
                    )
                  })
                }
              >
                Send to pilot outbox
              </Button>
            )}
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  )
}
