"use client"

import { useRef, useState } from "react"
import {
  ArrowLeft,
  ArrowRight,
  CircleAlert,
  ClipboardCheck,
  CloudUpload,
  FileSpreadsheet,
  FileText,
  FlaskConical,
  LoaderCircle,
  Mail,
  Plus,
  X,
} from "lucide-react"
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert"
import { Button } from "@/components/ui/button"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog"
import { Field, FieldGroup, FieldLabel } from "@/components/ui/field"
import { Input } from "@/components/ui/input"
import { ScanReview } from "@/components/scan-review"
import { CaseStatus } from "@/components/case-labels"
import { assess, usd } from "@/lib/submissions"
import { analyze, examplePacket } from "@/lib/intake/client"
import {
  checkSelection,
  newRecord,
  type Imported,
  type Packet,
} from "@/lib/intake/model"
import { saveSubmission } from "@/lib/workspace-client"
import { easternDay } from "@/reference/appetite"
import { cn } from "@/lib/utils"

function FilePicker({
  files,
  change,
  disabled,
  sample,
}: {
  files: File[]
  change: (files: File[]) => void
  disabled: boolean
  sample: () => void
}) {
  const input = useRef<HTMLInputElement>(null)
  const [dragging, setDragging] = useState(false)
  return (
    <FieldGroup className="gap-4">
      <Field data-disabled={disabled}>
        <FieldLabel htmlFor="packet-files" className="sr-only">
          Submission documents
        </FieldLabel>
        <Input
          id="packet-files"
          type="file"
          ref={input}
          className="hidden"
          accept=".pdf,.xlsx,.txt"
          multiple
          disabled={disabled}
          onChange={(event) => {
            if (event.target.files?.length)
              change([...files, ...event.target.files])
            event.target.value = ""
          }}
        />
        <div
          className={cn(
            "flex flex-col items-center gap-3 rounded-xl border border-dashed border-input bg-muted/40 px-4 py-8 text-center",
            dragging && "border-primary bg-primary/5"
          )}
          onDragOver={(event) => {
            event.preventDefault()
            setDragging(true)
          }}
          onDragLeave={() => setDragging(false)}
          onDrop={(event) => {
            event.preventDefault()
            setDragging(false)
            if (!disabled && event.dataTransfer.files.length)
              change([...files, ...event.dataTransfer.files])
          }}
        >
          <div className="grid size-12 place-items-center rounded-2xl bg-primary/10">
            <CloudUpload className="size-6 text-primary" strokeWidth={1.7} />
          </div>
          <div>
            <p className="text-base font-semibold tracking-tight">
              Drop documents here
            </p>
            <p className="mt-1 text-xs text-muted-foreground">
              PDF, XLSX or TXT · 6 files max · 5 MB each · 15 MB total
            </p>
          </div>
          <Button
            variant="outline"
            type="button"
            disabled={disabled}
            onClick={() => input.current?.click()}
          >
            Choose files
          </Button>
        </div>
      </Field>
      {files.length ? (
        <ul className="divide-y">
          {files.map((file, i) => {
            const Icon = /\.xlsx$/i.test(file.name)
              ? FileSpreadsheet
              : /\.txt$/i.test(file.name)
                ? Mail
                : FileText
            return (
              <li className="flex items-center gap-3 py-2" key={file.name}>
                <Icon className="size-4 shrink-0 text-muted-foreground" />
                <span className="min-w-0 flex-1 truncate">{file.name}</span>
                <span className="text-xs text-muted-foreground tabular-nums">
                  {Math.ceil(file.size / 1024)} KB
                </span>
                <Button
                  type="button"
                  disabled={disabled}
                  variant="ghost"
                  size="icon-sm"
                  aria-label={"Remove " + file.name}
                  onClick={() => change(files.filter((_, pos) => pos !== i))}
                >
                  <X />
                </Button>
              </li>
            )
          })}
        </ul>
      ) : (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border px-4 py-3">
          <div className="flex items-center gap-3">
            <FlaskConical className="size-5 text-muted-foreground" />
            <div>
              <p className="font-semibold tracking-tight">
                Birchway Office Supply
              </p>
              <p className="text-xs text-muted-foreground">
                4 sample files · Property + GL
              </p>
            </div>
          </div>
          <Button
            variant="secondary"
            size="sm"
            type="button"
            disabled={disabled}
            onClick={sample}
          >
            Try sample packet
          </Button>
        </div>
      )}
    </FieldGroup>
  )
}

function Preview({
  connected,
  packet,
  manualName,
  rename,
}: {
  connected: boolean
  packet: Packet
  manualName: string
  rename: (name: string) => void
}) {
  const { held, coverage, messages, action } = assess(
    packet,
    connected ? easternDay() : undefined
  )
  const { applicationUSD, scheduleUSD, glUSD, claimCount } = packet
  const difference =
    applicationUSD !== null && scheduleUSD !== null
      ? Math.abs(applicationUSD - scheduleUSD)
      : 0
  const source = (kind: string) => {
    const doc = packet.attachments.find((a) => a.kind === kind)
    return doc ? doc.filename + " · " + doc.source : "No matching file"
  }
  const rows = [
    ["Coverage", coverage, source("application")],
    ...(packet.coverage !== "gl" || scheduleUSD !== null
      ? [
          [
            "Property on application",
            applicationUSD === null ? "Missing" : usd(applicationUSD),
            source("application"),
          ],
          [
            "Property on schedule",
            scheduleUSD === null ? "Missing" : usd(scheduleUSD),
            source("schedule"),
          ],
        ]
      : []),
    ...(packet.coverage !== "property"
      ? [
          [
            "GL per occurrence",
            glUSD === null ? "Missing" : usd(glUSD),
            source("application"),
          ],
        ]
      : []),
    [
      "Reported claims",
      claimCount === null ? "Missing" : String(claimCount),
      source("loss"),
    ],
  ]
  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="min-w-0 flex-1">
          <p className="font-semibold wrap-anywhere">
            {packet.name || "Unknown applicant"}
          </p>
          <p className="text-xs wrap-anywhere text-muted-foreground">
            {[packet.reference, packet.industry].filter(Boolean).join(" · ")}
          </p>
        </div>
        <CaseStatus held={held} />
      </div>
      {!packet.name && (
        <FieldGroup>
          <Field>
            <FieldLabel htmlFor="applicant">
              Applicant name for manual review
            </FieldLabel>
            <Input
              value={manualName}
              maxLength={120}
              id="applicant"
              onChange={(e) => rename(e.target.value)}
              required
            />
          </Field>
        </FieldGroup>
      )}
      <Alert role="status">
        {held ? <CircleAlert /> : <ClipboardCheck />}
        <AlertTitle>
          {difference
            ? usd(difference) + " difference in property values"
            : action}
        </AlertTitle>
        <AlertDescription>
          {held ? (
            <ul className="flex flex-col gap-1">
              {messages.map((text, i) => (
                <li key={i}>{text}</li>
              ))}
            </ul>
          ) : (
            "The required documents are present. An underwriter will make the decision."
          )}
        </AlertDescription>
      </Alert>
      <dl className="divide-y">
        {rows.map(([label, value, origin]) => (
          <div
            key={label}
            className="flex items-center justify-between gap-4 py-2.5"
          >
            <dt className="min-w-0">
              {label}
              <span className="block text-xs wrap-anywhere text-muted-foreground">
                {origin}
              </span>
            </dt>
            <dd className="shrink-0 font-medium tabular-nums">{value}</dd>
          </div>
        ))}
      </dl>
    </div>
  )
}

type IntakeProps = {
  connected: boolean
  previous: Imported[]
  onCreate: (record: Imported) => void
}

export function IntakeDialog({ connected, previous, onCreate }: IntakeProps) {
  const [open, setOpen] = useState(false)
  const [files, setFiles] = useState<File[]>([])
  const [packet, setPacket] = useState<Packet>()
  const [manualName, setManualName] = useState("")
  const [error, setError] = useState("")
  const [busy, setBusy] = useState(false)
  const job = useRef<AbortController | null>(null)

  function close() {
    job.current?.abort()
    setBusy(false)
    setOpen(false)
    setFiles([])
    setPacket(undefined)
    setManualName("")
    setError("")
  }
  function change(next: File[]) {
    const problem = next.length ? checkSelection(next) : undefined
    setError(problem ?? "")
    if (!problem) setFiles(next)
  }
  async function read(sample = false) {
    if (busy) return
    const controller = new AbortController()
    job.current = controller
    const { signal } = controller
    setBusy(true)
    setError("")
    try {
      const selected = sample ? await examplePacket(signal) : files
      if (signal.aborted) return
      setFiles(selected)
      const result = await analyze(selected, signal)
      if (!signal.aborted) setPacket(result)
    } catch (err) {
      if (!signal.aborted)
        setError(
          err instanceof Error ? err.message : "Could not read these files."
        )
    } finally {
      if (!signal.aborted) setBusy(false)
    }
  }
  async function submit() {
    if (!packet) return
    const name = packet.name || manualName.trim()
    if (!name) return
    try {
      setBusy(true)
      const record = connected
        ? await saveSubmission(files, name)
        : newRecord({ ...packet, name }, files, previous)
      close()
      onCreate(record)
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Could not add the submission."
      )
    } finally {
      setBusy(false)
    }
  }

  return (
    <Dialog
      open={open}
      onOpenChange={(value) =>
        value ? setOpen(true) : busy && packet ? undefined : close()
      }
    >
      <DialogTrigger render={<Button variant="brand" />}>
        <Plus data-icon="inline-start" />
        New submission
      </DialogTrigger>
      <DialogContent className="max-h-[92dvh] gap-5 overflow-y-auto sm:max-w-xl">
        <DialogHeader>
          <DialogTitle>
            {packet ? "Check extracted details" : "New submission"}
          </DialogTitle>
          <DialogDescription>
            {packet
              ? "Check each source before adding this case to the inbox."
              : "Add one applicant’s documents. Use synthetic data only."}
          </DialogDescription>
        </DialogHeader>
        {packet ? (
          <>
            <Preview
              connected={connected}
              packet={packet}
              manualName={manualName}
              rename={setManualName}
            />
            {files
              .filter((f) =>
                packet.attachments.some(
                  (a) =>
                    a.filename === f.name &&
                    a.kind === "other" &&
                    /\.pdf$/i.test(a.filename)
                )
              )
              .map((file) => (
                <ScanReview key={file.name} file={file} />
              ))}
          </>
        ) : (
          <FilePicker
            files={files}
            change={change}
            disabled={busy}
            sample={() => read(true)}
          />
        )}
        {error && (
          <Alert variant="destructive">
            <CircleAlert />
            <AlertTitle>Check your files</AlertTitle>
            <AlertDescription className="wrap-anywhere">
              {error}
            </AlertDescription>
          </Alert>
        )}
        <p className="text-xs leading-relaxed text-muted-foreground">
          {connected
            ? "Saving adds these synthetic files to the shared inbox. When automation is enabled, Lyzr processes the evidence and may use credits."
            : "Sample review date · Dec 31, 2026. Files stay in this tab until you refresh."}
        </p>
        <DialogFooter>
          {packet ? (
            <>
              <Button
                variant="outline"
                disabled={busy}
                onClick={() => {
                  setPacket(undefined)
                  setError("")
                  setManualName("")
                }}
              >
                <ArrowLeft data-icon="inline-start" />
                Back to files
              </Button>
              <Button
                onClick={submit}
                disabled={busy || (!packet.name && !manualName.trim())}
              >
                {busy ? "Saving…" : "Add to inbox"}
                <ArrowRight data-icon="inline-end" />
              </Button>
            </>
          ) : (
            <>
              <Button variant="outline" onClick={close}>
                Cancel
              </Button>
              <Button disabled={busy || !files.length} onClick={() => read()}>
                {busy ? (
                  <>
                    <LoaderCircle
                      className="animate-spin"
                      data-icon="inline-start"
                    />
                    Reading files…
                  </>
                ) : (
                  <>
                    Read documents
                    <ArrowRight data-icon="inline-end" />
                  </>
                )}
              </Button>
            </>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
