"use client"

import { useEffect, useState } from "react"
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
      setState(await load(reviewId, !refresh))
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
      ) : state && !state.ready ? (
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

function SuperFlow({
  reviewId,
  onRefresh,
}: {
  reviewId: string
  onRefresh: () => void
}) {
  const [state, setState] = useState<FlowStatus>()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState("")
  useEffect(() => {
    let active = true
    superflow(reviewId)
      .then((s) => {
        if (active) setState(s)
      })
      .catch((e) => {
        if (active) setError(e.message)
      })
    return () => {
      active = false
    }
  }, [reviewId])
  const refresh = !!error || !state || state.pending
  async function run() {
    if (busy) return
    setBusy(true)
    setError("")
    try {
      setState(await superflow(reviewId, !refresh))
      onRefresh()
    } catch (e) {
      setError(
        e instanceof Error
          ? e.message
          : "Check the saved reports before retrying."
      )
      onRefresh()
    } finally {
      setBusy(false)
    }
  }
  return (
    <Alert>
      <Workflow />
      <AlertTitle>
        Lyzr SuperFlow{" "}
        {state && (
          <Badge variant="secondary">{state.completed} of 3 saved</Badge>
        )}
      </AlertTitle>
      <AlertDescription>
        <p role="status">
          {error
            ? error
            : busy
              ? "Checking the review and running any missing steps. Leave this panel open."
              : !state
                ? "Checking saved reports…"
                : state.completed === 3
                  ? "All three reports are available below. No further agent calls are needed."
                  : state.pending
                    ? "A run is in progress. Check its status before starting another."
                    : !state.configured
                      ? "Connect SuperFlow on the server to run the agents together."
                      : "Run the missing steps in order using synthetic evidence. Lyzr may charge credits. No correspondence is sent or decision recorded."}
        </p>
        {(error || (state && state.completed < 3 && state.configured)) && (
          <Button size="sm" onClick={run} disabled={busy} aria-busy={busy}>
            {busy
              ? "Working…"
              : refresh
                ? "Check workflow status"
                : state?.failed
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
  const [reports, setReports] = useState(0)
  const [progress, setProgress] = useState(0)
  const update = () => setProgress((v) => v + 1)
  const { reviewId } = props.remote
  return (
    <div className="flex flex-col gap-4">
      {props.role === "assistant" && !props.remote.decision && (
        <SuperFlow
          key={progress}
          reviewId={reviewId}
          onRefresh={() => setReports((v) => v + 1)}
        />
      )}
      <Tabs key={reports} defaultValue="documents" className="gap-5">
        <TabsList
          aria-label="Review agents"
          className="w-full justify-start overflow-x-auto"
        >
          <TabsTrigger value="documents">1 · Documents</TabsTrigger>
          <TabsTrigger value="brief">2 · Brief</TabsTrigger>
          <TabsTrigger value="broker">3 · Broker</TabsTrigger>
        </TabsList>
        <TabsContent value="documents">
          <DocumentRead reviewId={reviewId} onChange={update} />
        </TabsContent>
        <TabsContent value="brief">
          <AgentStep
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
