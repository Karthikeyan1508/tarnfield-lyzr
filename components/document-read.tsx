"use client"

import { useEffect, useState } from "react"
import {
  FileSearch,
  LoaderCircle,
  RefreshCw,
  TriangleAlert,
  ScanText,
} from "lucide-react"
import { Button } from "@/components/ui/button"
import { Badge } from "@/components/ui/badge"
import { Separator } from "@/components/ui/separator"
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert"
import { documentRead } from "@/lib/workspace-client"
import {
  flags,
  kinds,
  labels,
  type AgentState,
  type AgentRun,
} from "@/lib/agents/document"

function Evidence({ run }: { run: AgentRun }) {
  const { report } = run
  const matches = report.facts.filter((f) => f.match).length
  return (
    <div className="flex flex-col gap-5">
      <div className="flex flex-col gap-1.5">
        <p className="font-semibold">
          {matches} of {report.facts.length} readings match the saved fields
        </p>
        <p className="text-xs text-muted-foreground">
          Run by {run.actor} · {new Date(run.at).toLocaleString()} ·{" "}
          {run.version}
        </p>
      </div>
      {(report.warnings.length > 0 || report.concerns.length > 0) && (
        <Alert>
          <TriangleAlert />
          <AlertTitle>Check the evidence</AlertTitle>
          <AlertDescription>
            <ul className="flex flex-col gap-2">
              {report.warnings.map((w) => (
                <li key={w}>{w}</li>
              ))}
              {report.concerns.map((c, i) => (
                <li key={i}>
                  {flags[c.reason]} · {c.filename} · {c.location}
                  <div className="wrap-anywhere">{c.excerpt}</div>
                </li>
              ))}
            </ul>
          </AlertDescription>
        </Alert>
      )}
      <section className="flex flex-col gap-2">
        <h3 className="text-base font-semibold tracking-tight">
          Document classification
        </h3>
        {report.documents.map((d) => (
          <div
            key={d.id}
            className="flex flex-wrap items-center justify-between gap-2"
          >
            <span className="wrap-anywhere text-muted-foreground">
              {d.filename}
            </span>
            <Badge variant={d.check ? "outline" : "secondary"}>
              {kinds[d.kind]}
              {d.check ? " · Check" : ""}
            </Badge>
          </div>
        ))}
      </section>
      <Separator />
      <section>
        <h3 className="text-base font-semibold tracking-tight">
          Source comparison
        </h3>
        <p className="mt-1 text-xs leading-relaxed text-muted-foreground">
          A match means the cited value agrees with the saved field. Check all
          new or different values against the originals.
        </p>
        <dl className="mt-4 divide-y rounded-xl border px-4">
          {report.facts.map((f) => (
            <div
              key={f.field + f.sourceId}
              className="flex flex-col gap-1.5 py-3"
            >
              <dt className="flex flex-wrap items-center justify-between gap-1 text-muted-foreground">
                {labels[f.field]}
                <Badge variant={f.match ? "ready" : "attention"}>
                  {f.match ? "Matches" : "Check source"}
                </Badge>
              </dt>
              <dd className="font-semibold wrap-anywhere tabular-nums">
                {f.verbatim}
              </dd>
              <dd className="text-xs wrap-anywhere text-muted-foreground">
                {f.filename} · {f.location}
              </dd>
              {f.excerpt !== f.verbatim && (
                <dd className="border-l-2 pl-2 text-xs leading-relaxed wrap-anywhere text-muted-foreground">
                  {f.excerpt}
                </dd>
              )}
            </div>
          ))}
        </dl>
      </section>
      <p className="text-xs wrap-anywhere text-muted-foreground">
        Lyzr · {run.model} · Run {run.runId}
      </p>
    </div>
  )
}

export function DocumentRead({
  blocked,
  reviewId,
  onChange,
}: {
  blocked: boolean
  reviewId: string
  onChange: () => void
}) {
  const [state, setState] = useState<AgentState>()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState("")
  useEffect(() => {
    let active = true
    documentRead(reviewId)
      .then((data) => {
        if (active) setState(data)
      })
      .catch((e) => {
        if (active) setError(e.message)
      })
    return () => {
      active = false
    }
  }, [reviewId])
  async function get(start: boolean) {
    setBusy(true)
    setError("")
    try {
      setState(await documentRead(reviewId, start))
      onChange()
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not open this review.")
    } finally {
      setBusy(false)
    }
  }
  const refresh = !state || state.pending
  return (
    <div className="flex flex-col gap-5">
      <div className="flex items-center gap-3">
        <div className="flex size-10 shrink-0 items-center justify-center rounded-lg border bg-muted">
          <ScanText className="size-5" />
        </div>
        <div>
          <h3 className="text-base font-semibold tracking-tight">
            Document intelligence
          </h3>
          <p className="mt-0.5 text-xs text-muted-foreground">
            Independent first read · Lyzr
          </p>
        </div>
      </div>
      {error && (
        <Alert variant="destructive">
          <TriangleAlert />
          <AlertTitle>Read unavailable</AlertTitle>
          <AlertDescription>{error}</AlertDescription>
        </Alert>
      )}
      {!state && !error && <p role="status">Opening the saved review…</p>}
      {state?.last ? (
        <Evidence run={state.last} />
      ) : (
        <>
          {state && (
            <p className="leading-relaxed text-muted-foreground">
              Compare the agent’s findings with the saved review. Every proposed
              value must appear in the cited source.
            </p>
          )}
          {state && !state.configured ? (
            <Alert>
              <FileSearch />
              <AlertTitle>Agent setup required</AlertTitle>
              <AlertDescription>
                Connect the Lyzr agent in the server environment. No documents
                have been sent by this action.
              </AlertDescription>
            </Alert>
          ) : blocked && !error ? null : state && !state.canRun ? (
            <p>An assistant can start a read on an open submission.</p>
          ) : (
            (state || error) && (
              <>
                {state?.pending ? (
                  <p role="status">
                    A read is in progress. Check again shortly.
                  </p>
                ) : (
                  state && (
                    <p className="text-xs leading-relaxed text-muted-foreground">
                      For synthetic cases only. Running the agent sends
                      extracted text and cells to Lyzr and may use credits. No
                      underwriting decision will be made.
                    </p>
                  )
                )}
                {state?.failed && !error && (
                  <p>
                    The previous attempt failed. The saved review is unchanged.
                  </p>
                )}
                <Button
                  disabled={busy}
                  onClick={() => get(!refresh && !blocked)}
                >
                  {busy ? (
                    <LoaderCircle
                      className="animate-spin"
                      data-icon="inline-start"
                    />
                  ) : refresh ? (
                    <RefreshCw data-icon="inline-start" />
                  ) : (
                    <FileSearch data-icon="inline-start" />
                  )}
                  {busy
                    ? "Working…"
                    : refresh
                      ? "Check status"
                      : "Run document read"}
                </Button>
              </>
            )
          )}
        </>
      )}
    </div>
  )
}
