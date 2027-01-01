"use client"

import { useEffect, useEffectEvent, useState } from "react"
import {
  Empty,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
  EmptyDescription,
} from "@/components/ui/empty"
import type { BrokerReport } from "@/lib/agents/broker"
import {
  ClipboardList,
  NotebookPen,
  Workflow,
  TriangleAlert,
  MailCheck,
} from "lucide-react"
import { Button } from "@/components/ui/button"
import { Badge } from "@/components/ui/badge"
import { Alert, AlertTitle, AlertDescription } from "@/components/ui/alert"
import { Separator } from "@/components/ui/separator"
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs"
import {
  ApproveMessage,
  type FollowUpProps,
} from "@/components/review-follow-up"
import { DocumentRead } from "@/components/document-read"
import {
  brokerDraft,
  underwritingBrief,
  superflow,
  superflowHistory,
  WorkspaceRequestError,
  type FlowEvent,
  type FlowStatus,
} from "@/lib/workspace-client"
import { actions, type BriefReport, type Reading } from "@/lib/agents/brief"
import { labels, type AgentRun, type AgentState } from "@/lib/agents/document"

const headings = {
  request: "Coverage request",
  property: "Property values",
  liability: "General liability",
  loss: "Claims history",
  construction: "Construction",
  revenue: "Annual revenue",
}

function Sources({ citations }: { citations: Reading[] }) {
  const refs = new Map<string, string[]>()
  for (const c of citations) {
    const location = c.filename + " · " + c.location
    refs.set(location, [...(refs.get(location) ?? []), c.sourceId])
  }
  return (
    <ul className="flex flex-col gap-1 border-l-2 pl-3 text-xs leading-relaxed wrap-anywhere text-muted-foreground">
      {Array.from(refs, ([location, ids]) => (
        <li key={location}>
          {location} · {ids.join(", ")}
        </li>
      ))}
    </ul>
  )
}

function Report({ run }: { run: AgentRun<BriefReport> }) {
  const { report } = run
  return (
    <>
      <div className="flex flex-col gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <Badge variant="secondary">
            {report.finding.replaceAll("_", " ")}
          </Badge>
          <span className="text-xs text-muted-foreground">
            Saved review · {report.guideVersion} · {report.ruleIds.join(", ")}
          </span>
        </div>
        <p className="text-xs text-muted-foreground">
          For human review only. The saved finding is unchanged.
        </p>
      </div>
      {report.followUps.length > 0 && (
        <Alert>
          <ClipboardList />
          <AlertTitle>For the assistant to check</AlertTitle>
          <AlertDescription>
            <ul className="flex flex-col gap-3">
              {report.followUps.map((item) => (
                <li
                  key={item.action}
                  className="flex flex-col gap-1 wrap-anywhere"
                >
                  <span>{actions[item.action]}</span>
                  {item.details.map((detail, i) => (
                    <span key={i}>{detail}</span>
                  ))}
                  {item.action === "verify_candidates" &&
                    item.citations.map((c) => (
                      <span className="font-medium" key={c.field + c.sourceId}>
                        {labels[c.field]} · {c.verbatim}
                      </span>
                    ))}
                  {!!item.citations.length && (
                    <Sources citations={item.citations} />
                  )}
                </li>
              ))}
            </ul>
          </AlertDescription>
        </Alert>
      )}
      {report.sections.map((section) => (
        <section key={section.topic} className="flex flex-col gap-2">
          <h4 className="text-[0.9375rem] font-semibold tracking-tight">
            {headings[section.topic]}
          </h4>
          <p className="leading-relaxed wrap-anywhere">{section.sentence}</p>
          <Sources citations={section.citations} />
        </section>
      ))}
      <Separator />
      <p className="text-xs leading-relaxed wrap-anywhere text-muted-foreground">
        Prepared by {run.actor} · {new Date(run.at).toLocaleString()}
        <br />
        Lyzr · {run.model} · {run.version}
        <br />
        Document read · {report.documentRunId}
      </p>
    </>
  )
}

function BrokerResult({
  run,
  ...props
}: { run: AgentRun<BrokerReport> } & FollowUpProps) {
  const { draft, citations, internalChecks } = run.report
  return (
    <>
      {draft ? (
        <>
          {!props.remote.history[0]?.approval && (
            <div className="flex flex-wrap items-center gap-2">
              <Badge variant="secondary">Draft only</Badge>
              <span className="text-xs text-muted-foreground">
                {props.remote.decision
                  ? "Review closed · Nothing sent"
                  : "Awaiting human review · Nothing sent"}
              </span>
            </div>
          )}
          <section className="flex flex-col gap-3 rounded-xl border bg-card p-4">
            <h4 className="text-xs font-medium text-muted-foreground">
              Subject
            </h4>
            <p className="font-semibold wrap-anywhere">{draft.subject}</p>
            <Separator />
            <p className="leading-relaxed wrap-anywhere whitespace-pre-line">
              {draft.body}
            </p>
          </section>
          <Separator />
          {citations.length > 0 && (
            <section className="flex flex-col gap-2">
              <h4 className="font-semibold">Evidence for this request</h4>
              {citations.map((c) => (
                <div className="flex flex-col gap-1" key={c.field + c.sourceId}>
                  <p>
                    {labels[c.field]} · {c.verbatim}
                  </p>
                  <Sources citations={[c]} />
                </div>
              ))}
            </section>
          )}
          <ApproveMessage
            {...props}
            runId={run.runId}
            subject={draft.subject}
            body={draft.body}
          />
          {draft.topics.includes("loss_history") ? (
            <p className="text-xs text-muted-foreground">
              Check the loss history gap in the saved review before using this
              draft.
            </p>
          ) : null}
        </>
      ) : (
        <Empty className="p-5">
          <EmptyHeader>
            <EmptyMedia variant="icon">
              <MailCheck />
            </EmptyMedia>
            <EmptyTitle>No broker draft</EmptyTitle>
            <EmptyDescription>
              No supported request for property clarification or loss history
              was found. Nothing was sent.
            </EmptyDescription>
          </EmptyHeader>
        </Empty>
      )}
      {internalChecks && (
        <Alert>
          <ClipboardList />
          <AlertTitle>Internal review</AlertTitle>
          <AlertDescription>
            Check the outstanding items in the brief. Internal checks stay out
            of broker correspondence.
          </AlertDescription>
        </Alert>
      )}
      <p className="text-xs leading-relaxed wrap-anywhere text-muted-foreground">
        Checked by {run.actor} · {new Date(run.at).toLocaleString()}
        <br />
        Lyzr · {run.model} · {run.version}
      </p>
    </>
  )
}

type StepProps<T> = {
  blocked: boolean
  onChange: () => void
  reviewId: string
  load: (
    reviewId: string,
    start?: boolean
  ) => Promise<AgentState<T> & { ready: boolean }>
  result: (props: { run: AgentRun<T> }) => React.ReactNode
  title: string
  description: string
  prerequisite: string
  button: string
}

function AgentStep<T>({
  blocked,
  onChange,
  reviewId,
  load,
  result: Result,
  title,
  description,
  prerequisite,
  button,
}: StepProps<T>) {
  const [state, setState] = useState<AgentState<T> & { ready: boolean }>()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState("")
  useEffect(() => {
    let active = true
    load(reviewId)
      .then((value) => {
        if (active) setState(value)
      })
      .catch((e) => {
        if (active) setError(e.message)
      })
    return () => {
      active = false
    }
  }, [reviewId, load])
  const refresh = !state || state.pending || !!error
  async function request() {
    setBusy(true)
    setError("")
    try {
      setState(await load(reviewId, !refresh && !blocked))
      onChange()
    } catch (e) {
      setError(e instanceof Error ? e.message : "Unable to load this review.")
    } finally {
      setBusy(false)
    }
  }
  return (
    <div className="flex flex-col gap-5">
      <div className="flex flex-col gap-1">
        <h3 className="text-base font-semibold tracking-tight">{title}</h3>
        <p className="text-xs text-muted-foreground">
          Lyzr · Synthetic cases only
        </p>
      </div>
      {error && (
        <Alert variant="destructive">
          <TriangleAlert />
          <AlertTitle>Request unavailable</AlertTitle>
          <AlertDescription>{error}</AlertDescription>
        </Alert>
      )}
      {state?.last ? (
        <Result run={state.last} />
      ) : !state && !error ? (
        <p role="status">Opening the saved review…</p>
      ) : blocked && !error ? null : state && !state.ready ? (
        <p>{prerequisite}</p>
      ) : state && !state.configured ? (
        <p>Connect this Lyzr agent in the server environment.</p>
      ) : state && !state.canRun ? (
        <p>An assistant can run this agent on an open submission.</p>
      ) : (
        <>
          {state?.pending ? (
            <p role="status">A request is in progress. Check again shortly.</p>
          ) : (
            <>
              <p className="leading-relaxed">{description}</p>
              <p className="text-xs leading-relaxed text-muted-foreground">
                This sends selected evidence to Lyzr and may use credits. The
                saved review and underwriting decisions stay unchanged.
              </p>
            </>
          )}
          {state?.failed && !error && (
            <p>
              The previous attempt failed. Check the originals before retrying.
            </p>
          )}
          <Button disabled={busy} aria-busy={busy} onClick={request}>
            <NotebookPen data-icon="inline-start" />
            {busy ? "Working…" : refresh ? "Check status" : button}
          </Button>
        </>
      )}
    </div>
  )
}

const stages = {
  document: "Document intelligence",
  brief: "Underwriting brief",
  broker: "Broker correspondence",
}

export function FlowHistory({ reviewId }: { reviewId: string }) {
  const [events, setEvents] = useState<FlowEvent[]>()
  const [error, setError] = useState("")
  const [reload, setReload] = useState(0)
  useEffect(() => {
    let active = true
    let timer: ReturnType<typeof setTimeout>
    async function refresh() {
      try {
        const items = await superflowHistory(reviewId)
        if (!active) return
        setEvents(items)
        setError("")
        const latest = items[0]
        if (
          latest?.recent &&
          (latest.event.endsWith("_started") ||
            latest.event === "superflow_progress")
        )
          timer = setTimeout(refresh, 5000)
      } catch {
        if (active) setError("Could not refresh workflow history.")
      }
    }
    void refresh()
    return () => {
      active = false
      clearTimeout(timer)
    }
  }, [reviewId, reload])
  if (error)
    return (
      <li>
        <Alert variant="attention">
          <TriangleAlert />
          <AlertTitle>{error}</AlertTitle>
          <AlertDescription>
            <Button
              variant="outline"
              size="sm"
              onClick={() => setReload((n) => n + 1)}
            >
              Reload history
            </Button>
          </AlertDescription>
        </Alert>
      </li>
    )
  if (!events?.length) return null
  // The newest event of each attempt gives its outcome. An execution ID is
  // available from the first progress update, including for failed attempts.
  const attempts = new Map<string, FlowEvent>()
  for (const [index, event] of events.entries()) {
    const id = event.run ?? "rejected-" + index
    const latest = attempts.get(id)
    if (!latest) attempts.set(id, { ...event })
    else if (!latest.execution && event.execution) {
      latest.execution = event.execution
      latest.version = event.version
    }
  }
  return (
    <li className="flex flex-col gap-4">
      <h3 className="font-heading text-lg font-semibold tracking-tight">
        SuperFlow history
      </h3>
      {Array.from(attempts, ([id, item]) => {
        const status = item.event.endsWith("_completed")
          ? "Completed"
          : item.event.endsWith("_failed") || item.message
            ? "Failed"
            : !item.recent
              ? "Interrupted"
              : item.stage
                ? item.phase === "validating"
                  ? "Validating"
                  : item.execution
                    ? "Running"
                    : "Starting"
                : "Started"
        return (
          <div key={id} className="flex flex-col gap-1.5 text-sm">
            <div className="flex flex-wrap items-center gap-2">
              <Badge variant="secondary">{status}</Badge>
              <span className="font-medium">
                Revision {item.revision}
                {item.version ? " · Live v" + item.version : ""}
              </span>
            </div>
            <p className="text-muted-foreground">
              {item.trigger === "automatic"
                ? "Automatic"
                : item.trigger === "recovery"
                  ? "Recovery"
                  : "Manual"}{" "}
              · {item.actor} · {new Date(item.at).toLocaleString()}
            </p>
            {item.execution && (
              <p className="text-xs wrap-anywhere text-muted-foreground">
                Execution {item.execution}
              </p>
            )}
            {item.message && <p>{item.message}</p>}
          </div>
        )
      })}
    </li>
  )
}

function SuperFlow({
  onBlock,
  reviewId,
  onRefresh,
}: {
  reviewId: string
  onBlock: (blocked: boolean) => void
  onRefresh: () => void
}) {
  const [state, setState] = useState<FlowStatus>()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState("")
  const [reload, setReload] = useState(0)
  const [runError, setRunError] = useState("")
  const refreshReports = useEffectEvent(onRefresh)
  const block = useEffectEvent(onBlock)
  useEffect(() => {
    let active = true
    let timer: ReturnType<typeof setTimeout>
    let waiting = false
    let failures = 0
    let loading = false
    async function poll() {
      if (!active || loading || document.hidden) return
      clearTimeout(timer)
      loading = true
      try {
        const result = await superflow(reviewId)
        if (!active) return
        failures = 0
        block(busy || result.pending || !!result.recoverable)
        setState(result)
        setError("")
        if (result.pending || busy) {
          waiting = true
          timer = setTimeout(
            poll,
            result.queued ? (result.message ? 30000 : 5000) : 2500
          )
        } else if (waiting) refreshReports()
      } catch (e) {
        if (!active) return
        block(true)
        if (
          e instanceof WorkspaceRequestError &&
          [401, 403, 422].includes(e.status)
        ) {
          setError(e.message)
          return
        }
        failures++
        if (failures <= 2) {
          setError("Connection interrupted. Rechecking workflow status…")
          timer = setTimeout(poll, 1500 * failures)
        } else {
          setError(
            "Workflow status is unavailable. Check again before starting another run."
          )
        }
      } finally {
        loading = false
      }
    }
    void poll()
    document.addEventListener("visibilitychange", poll)
    return () => {
      active = false
      clearTimeout(timer)
      document.removeEventListener("visibilitychange", poll)
    }
  }, [reviewId, busy, reload])
  async function run() {
    if (busy) return
    if (error || !state) {
      setReload((v) => v + 1)
      return
    }
    onBlock(true)
    setRunError("")
    setBusy(true)
    try {
      await superflow(reviewId, state.recoverable ? "recover" : true)
    } catch (e) {
      setRunError(
        e instanceof Error
          ? e.message
          : "Check the saved reports before retrying."
      )
    } finally {
      setBusy(false)
      onRefresh()
    }
  }
  const pending = busy || state?.pending
  const attention =
    !!error ||
    (!pending && state?.completed !== 3 && (state?.failed || !!runError))
  return (
    <Alert
      variant={attention ? "attention" : "default"}
      role="region"
      aria-label="Lyzr workflow"
    >
      <Workflow />
      <AlertTitle className="flex flex-wrap items-center gap-2">
        Lyzr SuperFlow
        {state?.version && (
          <span className="text-xs font-normal text-muted-foreground">
            Live v{state.version}
          </span>
        )}
        {state && (
          <Badge variant="secondary">{state.completed} of 3 saved</Badge>
        )}
      </AlertTitle>
      <AlertDescription className="flex flex-col items-start gap-2">
        <p role="status">
          {error ||
            (!state
              ? "Checking saved reports…"
              : state.completed === 3
                ? "All three reports are available below. The agents cannot send email."
                : state.queued
                  ? state.message ||
                    "Queued for automatic review. You can close this panel."
                  : pending
                    ? state?.phase === "validating"
                      ? "Validating citations and saving reports…"
                      : state?.phase === "running"
                        ? "Live workflow running. Reports appear together after validation."
                        : state.recoverable
                          ? "Retrieving the previous execution…"
                          : "Checking evidence and starting the workflow…"
                    : !state.configured
                      ? "Connect the three agents and the deployed workflow on the server."
                      : runError ||
                        state.message ||
                        "Run the missing steps in order using synthetic evidence. Lyzr may charge credits. No correspondence is sent or decision recorded.")}
        </p>
        {pending && (
          <ol className="flex flex-wrap gap-2" aria-label="Workflow steps">
            {Object.entries(stages).map(([key, label], i) => (
              <li key={key}>
                <Badge
                  variant={
                    i < (state?.completed ?? 0) ? "secondary" : "outline"
                  }
                >
                  {i + 1} · {label}
                </Badge>
              </li>
            ))}
          </ol>
        )}
        {!busy &&
          (error ||
            (state &&
              state.completed < 3 &&
              state.configured &&
              !state.pending)) && (
            <Button size="sm" onClick={run}>
              {error
                ? "Check workflow status"
                : state?.recoverable
                  ? "Recover saved execution"
                  : state?.failed || runError
                    ? "Retry SuperFlow"
                    : state?.completed
                      ? "Continue SuperFlow"
                      : "Run SuperFlow"}
            </Button>
          )}
      </AlertDescription>
    </Alert>
  )
}

export function ReviewAgents(props: FollowUpProps) {
  const supervised = props.role === "assistant" && !props.remote.decision
  const [blocked, setBlocked] = useState(supervised)
  const [reports, setReports] = useState(0)
  const [progress, setProgress] = useState(0)
  const update = () => setProgress((v) => v + 1)
  const { reviewId } = props.remote
  return (
    <div className="flex flex-col gap-4">
      {supervised && (
        <SuperFlow
          onBlock={setBlocked}
          key={reviewId + progress}
          reviewId={reviewId}
          onRefresh={() => setReports((v) => v + 1)}
        />
      )}
      <Tabs key={reviewId} defaultValue="documents" className="gap-5">
        <TabsList
          aria-label="Review agents"
          className="w-full justify-start overflow-x-auto"
        >
          <TabsTrigger value="documents">1 · Documents</TabsTrigger>
          <TabsTrigger value="brief">2 · Brief</TabsTrigger>
          <TabsTrigger value="broker">3 · Broker</TabsTrigger>
        </TabsList>
        <TabsContent value="documents">
          <DocumentRead
            key={reports}
            blocked={supervised && blocked}
            reviewId={reviewId}
            onChange={update}
          />
        </TabsContent>
        <TabsContent value="brief">
          <AgentStep
            key={reports}
            blocked={supervised && blocked}
            onChange={update}
            reviewId={reviewId}
            load={underwritingBrief}
            result={Report}
            title="Underwriting brief"
            button="Prepare brief"
            prerequisite="Complete the document read in Documents before preparing a brief."
            description="Summarize cited evidence and list the items that still need a human check."
          />
        </TabsContent>
        <TabsContent value="broker">
          <AgentStep
            key={reports}
            blocked={supervised && blocked}
            onChange={update}
            reviewId={reviewId}
            load={brokerDraft}
            result={({ run }) => <BrokerResult run={run} {...props} />}
            title="Broker correspondence"
            button="Check for a draft"
            prerequisite="Complete the document read and underwriting brief first."
            description="Check whether the broker needs to clarify property values or provide loss history. Any draft stays here for human review. Nothing is approved or sent."
          />
        </TabsContent>
      </Tabs>
    </div>
  )
}
