"use client"

import { useEffect, useState } from "react"
import { ClipboardList, NotebookPen, TriangleAlert } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Badge } from "@/components/ui/badge"
import { Alert, AlertTitle, AlertDescription } from "@/components/ui/alert"
import { Separator } from "@/components/ui/separator"
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs"
import { DocumentRead } from "@/components/document-read"
import { underwritingBrief } from "@/lib/workspace-client"
import {
  actions,
  type BriefReport,
  type BriefState,
  type Reading,
} from "@/lib/agents/brief"
import { labels, type AgentRun } from "@/lib/agents/document"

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
    <ul className="flex flex-col gap-1 text-xs wrap-anywhere text-muted-foreground">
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
        <section key={section.topic} className="flex flex-col gap-1.5">
          <h4 className="font-semibold">{headings[section.topic]}</h4>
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

function Brief({ reviewId }: { reviewId: string }) {
  const [state, setState] = useState<BriefState>()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState("")
  useEffect(() => {
    let active = true
    underwritingBrief(reviewId)
      .then((result) => {
        if (active) setState(result)
      })
      .catch((e) => {
        if (active) setError(e.message)
      })
    return () => {
      active = false
    }
  }, [reviewId])
  const refresh = !state || state.pending || !!error
  async function request() {
    setBusy(true)
    setError("")
    try {
      setState(await underwritingBrief(reviewId, !refresh))
    } catch (e) {
      setError(e instanceof Error ? e.message : "Unable to load this brief.")
    } finally {
      setBusy(false)
    }
  }
  return (
    <div className="flex flex-col gap-5">
      <div className="flex flex-col gap-1">
        <h3 className="font-semibold">Underwriting brief</h3>
        <p className="text-xs text-muted-foreground">
          Agent 2 · Lyzr · Synthetic cases only
        </p>
      </div>
      {error && (
        <Alert variant="destructive">
          <TriangleAlert />
          <AlertTitle>Brief unavailable</AlertTitle>
          <AlertDescription>{error}</AlertDescription>
        </Alert>
      )}
      {state?.last ? (
        <Report run={state.last} />
      ) : !state && !error ? (
        <p role="status">Opening the saved brief…</p>
      ) : state && !state.ready ? (
        <p>Complete the document read in Documents before preparing a brief.</p>
      ) : state && !state.configured ? (
        <p>Connect the Lyzr brief agent in the server environment.</p>
      ) : state && !state.canRun ? (
        <p>An assistant can prepare a brief on an open submission.</p>
      ) : (
        <>
          {state?.pending ? (
            <p role="status">A brief is in progress. Check again shortly.</p>
          ) : (
            <>
              <p className="leading-relaxed">
                Summarize cited evidence and list the items that still need a
                human check.
              </p>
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
            {busy ? "Working…" : refresh ? "Check status" : "Prepare brief"}
          </Button>
        </>
      )}
    </div>
  )
}

export function ReviewAgents({ reviewId }: { reviewId: string }) {
  return (
    <Tabs key={reviewId} defaultValue="documents" className="gap-5">
      <TabsList aria-label="Review agents" className="w-full">
        <TabsTrigger value="documents">1 · Documents</TabsTrigger>
        <TabsTrigger value="brief">2 · Brief</TabsTrigger>
      </TabsList>
      <TabsContent value="documents">
        <DocumentRead reviewId={reviewId} />
      </TabsContent>
      <TabsContent value="brief">
        <Brief reviewId={reviewId} />
      </TabsContent>
    </Tabs>
  )
}
