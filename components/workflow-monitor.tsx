"use client"

import { useState, useEffect, useRef, type ReactNode } from "react"
import {
  Activity,
  ArrowUpRight,
  ChevronDown,
  Clock3,
  RefreshCw,
  TriangleAlert,
} from "lucide-react"
import { Button } from "@/components/ui/button"
import { Badge } from "@/components/ui/badge"
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert"
import {
  Empty,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
  EmptyDescription,
} from "@/components/ui/empty"
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table"
import {
  DropdownMenu,
  DropdownMenuTrigger,
  DropdownMenuContent,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
} from "@/components/ui/dropdown-menu"
import {
  loadWorkflows,
  workflowCase,
  type WorkflowOverview,
  type WorkflowAttempt,
  type RunStatus,
} from "@/lib/workspace-client"
import type { Imported } from "@/lib/intake/model"

const labels = {
  all: "All statuses",
  queued: "Queued",
  running: "Running",
  completed: "Completed",
  failed: "Failed",
  interrupted: "Interrupted",
}
const triggers = {
  automatic: "Automatic",
  manual: "Manual",
  recovery: "Recovery",
}
const statusKeys = Object.keys(labels).filter((k) => k !== "all") as RunStatus[]
function duration(seconds: number | null) {
  if (seconds === null) return "—"
  if (seconds === 0) return "<1s"
  if (seconds < 60) return seconds + "s"
  if (seconds >= 3600)
    return (
      Math.floor(seconds / 3600) +
      "h " +
      Math.floor((seconds % 3600) / 60) +
      "m"
    )
  return Math.floor(seconds / 60) + "m " + (seconds % 60) + "s"
}
function Status({ status }: { status: RunStatus }) {
  const variant = {
    completed: "ready",
    running: "default",
    queued: "secondary",
    failed: "destructive",
    interrupted: "attention",
  } as const
  return <Badge variant={variant[status]}>{labels[status]}</Badge>
}
const workerLabels = {
  starting: "Worker starting",
  checking: "Checking queue",
  healthy: "Worker healthy",
  delayed: "Worker delayed",
  failed: "Check failed",
  unavailable: "Status unavailable",
}

type Props = {
  query: string
  children: ReactNode
  open: (file: Imported, history: boolean) => void
}
export function WorkflowMonitor({ query, children, open }: Props) {
  const [data, setData] = useState<WorkflowOverview>()
  const [last, setLast] = useState("")
  const [stale, setStale] = useState(false)
  const [paused, setPaused] = useState(false)
  const [refresh, setRefresh] = useState(0)
  const [filter, setFilter] = useState<keyof typeof labels>("all")
  const [opening, setOpening] = useState("")
  const [error, setError] = useState("")
  const active = useRef(false)
  useEffect(() => {
    active.current = true
    return () => {
      active.current = false
    }
  }, [])
  useEffect(() => {
    let stopped = false,
      loading = false
    let timer: ReturnType<typeof setTimeout>
    let lastActive = Date.now()
    function activity() {
      lastActive = Date.now()
    }
    function onVisibility() {
      if (document.hidden) return
      activity()
      void update()
    }
    async function update() {
      if (loading || stopped || document.hidden) return
      clearTimeout(timer)
      if (Date.now() - lastActive >= 300000) {
        setPaused(true)
        return
      }
      loading = true
      let delay = 30000
      try {
        const next = await loadWorkflows()
        if (stopped) return
        setData(next)
        setStale(false)
        setLast(new Date().toLocaleTimeString())
        if (
          next.runs.some(
            (r) =>
              r.status === "running" ||
              (r.status === "queued" && (r.seconds ?? 0) < 300)
          )
        ) {
          activity()
          delay = 5000
        }
      } catch {
        if (!stopped) setStale(true)
      } finally {
        loading = false
        if (!stopped) {
          setPaused(false)
          timer = setTimeout(update, delay)
        }
      }
    }
    void update()
    document.addEventListener("visibilitychange", onVisibility)
    document.addEventListener("pointerdown", activity)
    document.addEventListener("keydown", activity)
    return () => {
      stopped = true
      clearTimeout(timer)
      document.removeEventListener("visibilitychange", onVisibility)
      document.removeEventListener("pointerdown", activity)
      document.removeEventListener("keydown", activity)
    }
  }, [refresh])

  const health = stale || paused ? null : data?.health
  const warning =
    health === "delayed" || health === "failed" || health === "unavailable"
  const runs = data?.runs ?? []
  const rows = runs.filter(
    (r) =>
      (filter === "all" || filter === r.status) &&
      [r.inboxId, r.reference, r.name, r.actor, triggers[r.trigger]].some((x) =>
        x?.toLowerCase().includes(query.trim().toLowerCase())
      )
  )
  async function inspect(row: WorkflowAttempt) {
    if (opening) return
    setOpening(row.id)
    setError("")
    try {
      const record = await workflowCase(row.submission)
      if (active.current)
        open(
          record,
          record.remote?.revision !== row.revision || !!record.remote?.decision
        )
    } catch {
      if (active.current)
        setError(
          "Could not open the current submission. Refresh and try again."
        )
    } finally {
      if (active.current) setOpening("")
    }
  }
  return (
    <div className="flex min-w-0 flex-col gap-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="flex flex-col gap-2">
          <h1 className="font-heading text-[1.625rem] leading-tight font-semibold tracking-tight sm:text-[1.875rem]">
            Workflow monitor
          </h1>
          <div className="flex flex-wrap items-center gap-2 text-sm text-muted-foreground">
            {paused && <Badge variant="secondary">Updates paused</Badge>}
            {health && (
              <Badge
                variant={
                  warning
                    ? "attention"
                    : health === "healthy"
                      ? "ready"
                      : "secondary"
                }
              >
                {workerLabels[health]}
              </Badge>
            )}
            <span>
              Lyzr SuperFlow ·{" "}
              {paused
                ? "Refresh to resume updates"
                : data
                  ? data.automatic
                    ? data.worker === "external"
                      ? "External worker configured"
                      : data.worker === "local"
                        ? data.checked
                          ? "Worker last checked " +
                            new Date(data.checked).toLocaleTimeString()
                          : "Awaiting first successful check"
                        : "Automatic processing enabled"
                    : "Manual processing"
                  : "Shared inbox"}
            </span>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-3">
          {last && (
            <span className="text-xs text-muted-foreground tabular-nums">
              Updated {last}
            </span>
          )}
          <Button
            variant="outline"
            size="sm"
            onClick={() => {
              setError("")
              setRefresh((x) => x + 1)
            }}
          >
            <RefreshCw data-icon="inline-start" />
            Refresh
          </Button>
        </div>
      </div>
      {warning && (
        <Alert variant="attention">
          <TriangleAlert />
          <AlertTitle>
            {health === "failed"
              ? "The last queue check failed"
              : "Check the worker before retrying"}
          </AlertTitle>
          <AlertDescription>
            Queued submissions stay saved. Refresh to check progress. If this
            persists, ask an administrator to check the worker logs. Review
            History before starting another execution.
          </AlertDescription>
        </Alert>
      )}
      {(stale || error) && (
        <Alert variant="attention">
          <TriangleAlert />
          <AlertTitle>{error || "Workflow updates unavailable"}</AlertTitle>
          <AlertDescription>
            {stale && data ? "Showing the last successful update. " : ""}Check
            your connection or sign in again.
          </AlertDescription>
        </Alert>
      )}
      {!data && <div className="flex flex-wrap gap-3">{children}</div>}
      {!data && !stale && <p role="status">Loading workflow activity…</p>}
      {data && (
        <>
          <dl
            aria-label="Workflow totals"
            className="grid grid-cols-3 gap-y-4 rounded-xl border bg-card py-5 sm:grid-cols-6"
          >
            {(["all", ...statusKeys] as const).map((k) => (
              <div
                key={k}
                className="flex flex-col gap-1 px-2.5 sm:border-l sm:px-4 sm:first:border-l-0 lg:px-5"
              >
                <dt className="text-xs font-medium text-muted-foreground sm:text-sm">
                  {k === "all" ? "Total" : labels[k]}
                </dt>
                <dd className="font-heading text-2xl font-semibold tracking-tight tabular-nums">
                  {k === "all"
                    ? runs.length
                    : runs.filter((r) => r.status === k).length}
                </dd>
              </div>
            ))}
          </dl>
          <section
            aria-label="Workflow activity"
            className="flex min-w-0 flex-col gap-4"
          >
            <div className="flex flex-wrap items-center gap-3">
              {children}
              <DropdownMenu>
                <DropdownMenuTrigger
                  render={
                    <Button
                      variant="outline"
                      aria-label={"Filter runs · " + labels[filter]}
                    />
                  }
                >
                  {labels[filter]}
                  <ChevronDown data-icon="inline-end" />
                </DropdownMenuTrigger>
                <DropdownMenuContent align="start">
                  <DropdownMenuRadioGroup
                    value={filter}
                    onValueChange={(v) => setFilter(v as keyof typeof labels)}
                  >
                    {Object.entries(labels).map(([key, label]) => (
                      <DropdownMenuRadioItem key={key} value={key} closeOnClick>
                        {label}
                      </DropdownMenuRadioItem>
                    ))}
                  </DropdownMenuRadioGroup>
                </DropdownMenuContent>
              </DropdownMenu>
              <span
                role="status"
                className="ml-auto text-sm text-muted-foreground"
              >
                {rows.length} of {runs.length} runs
                {data.limited ? " · latest 100, active first" : ""}
              </span>
            </div>
            <div className="overflow-hidden rounded-xl border">
              {!rows.length ? (
                <Empty className="min-h-64">
                  <EmptyHeader>
                    <EmptyMedia variant="icon">
                      <Activity />
                    </EmptyMedia>
                    <EmptyTitle>
                      {runs.length
                        ? "No matching runs"
                        : "No workflow activity yet"}
                    </EmptyTitle>
                    <EmptyDescription>
                      {runs.length
                        ? "Change the status or search term."
                        : "Queued and completed SuperFlow runs will appear here."}
                    </EmptyDescription>
                  </EmptyHeader>
                </Empty>
              ) : (
                <Table aria-label="Workflow runs">
                  <TableHeader className="bg-muted">
                    <TableRow>
                      <TableHead className="pl-4 sm:pl-6">Submission</TableHead>
                      <TableHead className="hidden sm:table-cell">
                        Status
                      </TableHead>
                      <TableHead className="hidden xl:table-cell">
                        Trigger
                      </TableHead>
                      <TableHead className="hidden md:table-cell">
                        Started
                      </TableHead>
                      <TableHead className="hidden sm:table-cell">
                        Duration
                      </TableHead>
                      <TableHead className="w-12">
                        <span className="sr-only">Inspect</span>
                      </TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {rows.map((row) => {
                      const date = new Date(row.started)
                      const day = date.toLocaleDateString(undefined, {
                        month: "short",
                        day: "numeric",
                      })
                      const time = date.toLocaleTimeString(undefined, {
                        hour: "numeric",
                        minute: "2-digit",
                      })
                      return (
                        <TableRow
                          key={row.id}
                          className="cursor-pointer"
                          onClick={() => inspect(row)}
                        >
                          <TableCell className="py-4 pl-4 whitespace-normal sm:pl-6">
                            <div className="flex flex-col items-start gap-1.5 wrap-anywhere">
                              <span className="text-[.9375rem] leading-5 font-semibold text-balance">
                                {row.name}
                              </span>
                              <span className="text-xs text-muted-foreground">
                                {row.inboxId} · {row.reference} · Rev{" "}
                                {row.revision}
                                {row.version ? " · v" + row.version : ""}
                              </span>
                              <span className="text-xs text-muted-foreground xl:hidden">
                                {triggers[row.trigger]}
                                <span className="md:hidden">
                                  {" "}
                                  · {day}, {time}
                                </span>
                              </span>
                              <div className="mt-1 flex flex-wrap items-center gap-2 sm:hidden">
                                <Status status={row.status} />
                                <span className="flex items-center gap-1 text-xs text-muted-foreground">
                                  <Clock3 className="size-3" />
                                  {duration(row.seconds)}
                                </span>
                              </div>
                              {row.note && (
                                <p className="max-w-sm text-xs leading-relaxed text-muted-foreground">
                                  {row.note}
                                </p>
                              )}
                            </div>
                          </TableCell>
                          <TableCell className="hidden sm:table-cell">
                            <Status status={row.status} />
                          </TableCell>
                          <TableCell className="hidden xl:table-cell">
                            {triggers[row.trigger]}
                            <div className="mt-1 max-w-44 truncate text-xs text-muted-foreground">
                              {row.actor}
                            </div>
                          </TableCell>
                          <TableCell className="hidden md:table-cell">
                            <time dateTime={row.started}>
                              {day}
                              <span className="mt-1 block text-xs text-muted-foreground">
                                {time}
                              </span>
                            </time>
                          </TableCell>
                          <TableCell className="hidden tabular-nums sm:table-cell">
                            {duration(row.seconds)}
                          </TableCell>
                          <TableCell className="pr-3 sm:pr-5">
                            <Button
                              size="icon-sm"
                              variant="ghost"
                              disabled={!!opening}
                              aria-busy={opening === row.id}
                              aria-haspopup="dialog"
                              aria-label={
                                "Inspect " +
                                row.inboxId +
                                " revision " +
                                row.revision
                              }
                              onClick={(e) => {
                                e.stopPropagation()
                                void inspect(row)
                              }}
                            >
                              <ArrowUpRight />
                            </Button>
                          </TableCell>
                        </TableRow>
                      )
                    })}
                  </TableBody>
                </Table>
              )}
            </div>
          </section>
        </>
      )}
    </div>
  )
}
