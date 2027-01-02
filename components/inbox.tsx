"use client"

import { ownerLabel } from "@/lib/ownership"
import dynamic from "next/dynamic"
import { useEffect, useRef, useState } from "react"
import {
  Mail,
  Bell,
  ListChecks,
  ChartNoAxesCombined,
  Workflow,
  CircleAlert,
  Inbox as InboxIcon,
  CircleCheckBig,
  Forward,
  FileCheck2,
  ChevronDown,
  ArrowDown,
  ArrowRight,
  ArrowUp,
  ChevronRight,
  Search,
  SearchX,
  X,
} from "lucide-react"
import {
  decisionLabels,
  expiredReferral,
  outcome,
  reviewerName,
  type Decision,
} from "@/lib/decisions"
import { easternDay } from "@/reference/appetite"
import { Alert, AlertTitle, AlertDescription } from "@/components/ui/alert"
import { views, viewStaff, type View } from "@/lib/workspace-views"
import type { StaffSession } from "@/lib/workspace-client"
import { IntakeDialog } from "@/components/intake-dialog"
import type { Imported } from "@/lib/intake/model"
import { CaseStatus } from "@/components/case-labels"
import { SubmissionReview } from "@/components/submission-review"
import { Button } from "@/components/ui/button"
import {
  Empty,
  EmptyContent,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from "@/components/ui/empty"
import {
  InputGroup,
  InputGroupAddon,
  InputGroupButton,
  InputGroupInput,
} from "@/components/ui/input-group"
import { WorkflowMonitor } from "@/components/workflow-monitor"
import { Brand } from "@/components/brand"
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuTrigger,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
} from "@/components/ui/dropdown-menu"
import { Kbd } from "@/components/ui/kbd"
import { Sheet } from "@/components/ui/sheet"
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table"
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs"
import {
  prepare,
  prepareImport,
  samples,
  type Submission,
  type Verification,
} from "@/lib/submissions"

const BrokerMail = dynamic(() => import("@/components/broker-mail"))
const OperationsDashboard = dynamic(
  () => import("@/components/operations-dashboard"),
  { loading: () => <p role="status">Loading operations…</p> }
)

function SearchBox({
  query,
  change,
}: {
  query: string
  change: (value: string) => void
}) {
  const input = useRef<HTMLInputElement>(null)
  useEffect(() => {
    function focusSearch(event: KeyboardEvent) {
      if (
        event.key !== "/" ||
        event.metaKey ||
        event.altKey ||
        event.ctrlKey ||
        event.defaultPrevented
      )
        return
      if (
        document.querySelector('[role="dialog"]') ||
        (event.target instanceof HTMLElement &&
          event.target.closest("input, textarea, [contenteditable]"))
      )
        return
      event.preventDefault()
      input.current?.focus()
    }
    window.addEventListener("keydown", focusSearch)
    return () => window.removeEventListener("keydown", focusSearch)
  }, [])
  return (
    <InputGroup className="order-2 w-full sm:order-first sm:w-64 sm:shrink-0 lg:w-80">
      <InputGroupInput
        ref={input}
        value={query}
        onChange={(e) => change(e.target.value)}
        onKeyDown={(event) => {
          if (event.key === "Escape") change("")
        }}
        aria-label="Search submissions"
        placeholder="Search submissions…"
      />
      <InputGroupAddon>
        <Search />
      </InputGroupAddon>
      <InputGroupAddon align="inline-end">
        {query ? (
          <InputGroupButton
            size="icon-xs"
            aria-label="Clear search"
            onClick={() => {
              change("")
              input.current?.focus()
            }}
          >
            <X />
          </InputGroupButton>
        ) : (
          <Kbd className="hidden sm:inline-flex">/</Kbd>
        )}
      </InputGroupAddon>
    </InputGroup>
  )
}

type Case = Submission & { decision?: Decision | null; expired: boolean }
type QueueProps = {
  rows: Case[]
  oldest: boolean
  reverse: () => void
  open: (id: string) => void
}

function Queue({ rows, oldest, reverse, open }: QueueProps) {
  const decided = !!rows[0]?.decision
  const pending = outcome(rows[0]?.decision)?.action === "refer"
  const Arrow = oldest ? ArrowDown : ArrowUp
  return (
    <Table aria-label="Insurance submissions">
      <TableHeader className="bg-muted">
        <TableRow>
          <TableHead className="pl-4 sm:pl-6">Applicant</TableHead>
          <TableHead className="hidden xl:table-cell">Coverage</TableHead>
          <TableHead className="hidden md:table-cell">
            Broker & start date
          </TableHead>
          <TableHead className="hidden sm:table-cell">
            {pending
              ? "Status & assignee"
              : decided
                ? "Outcome & reviewer"
                : "Status & next step"}
          </TableHead>
          <TableHead
            className="w-16 pr-1 min-[440px]:w-32 sm:pr-5"
            aria-sort={
              pending
                ? "ascending"
                : decided
                  ? "descending"
                  : oldest
                    ? "ascending"
                    : "descending"
            }
          >
            {decided ? (
              pending ? (
                "Referred"
              ) : (
                "Decided"
              )
            ) : (
              <Button
                variant="ghost"
                size="xs"
                className="-ml-2"
                onClick={reverse}
                title={oldest ? "Show newest first" : "Show oldest first"}
              >
                {rows.some((row) => row.imported?.remote) ? "Received" : "Age"}
                <Arrow data-icon="inline-end" />
              </Button>
            )}
          </TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {rows.map((file) => {
          const docs =
            file.files.length +
            (file.imported && file.confirmation ? 1 : 0) +
            (file.verified ? file.replyFiles.length : 0)
          const broker = file.sender.split("<")[0].trim() || "Unknown broker"
          const status = (
            <CaseStatus
              held={file.held}
              decision={file.decision}
              expired={file.expired}
            />
          )
          const owner = file.imported?.remote
            ? ownerLabel(
                file.imported.remote.assignments?.at(-1),
                file.decision
              )
            : null
          const action = reviewerName(file.decision) ?? file.action
          const received =
            file.decision || file.imported?.remote
              ? new Date(
                  outcome(file.decision)?.at ?? file.imported?.receivedAt ?? ""
                ).toLocaleDateString("en-US", {
                  month: "short",
                  day: "numeric",
                  timeZone: "America/New_York",
                })
              : file.imported
                ? "New"
                : file.ageHours + "h"
          return (
            <TableRow
              key={file.id}
              className="group/row cursor-pointer focus-within:bg-muted/60 sm:[&>td]:py-4 sm:[&>td:not(:last-child)]:align-top"
              onClick={() => open(file.id)}
            >
              <TableCell className="py-4 pl-4 whitespace-normal sm:pl-6">
                <div className="flex min-w-0 flex-col items-start gap-1 wrap-anywhere">
                  <span className="text-[0.9375rem] leading-5 font-semibold tracking-[-0.01em]">
                    {file.name}
                  </span>
                  <span className="flex flex-wrap items-baseline gap-x-1.5 gap-y-1 text-[0.8125rem] leading-[1.125rem] text-muted-foreground tabular-nums">
                    <span>{file.id}</span>
                    {file.imported?.reference && (
                      <span className="font-medium text-foreground">
                        · {file.imported.reference}
                      </span>
                    )}
                    <span className="whitespace-nowrap">
                      · {docs} {docs === 1 ? "file" : "files"}
                    </span>
                    <span className="whitespace-nowrap xl:hidden">
                      · {file.coverage}
                    </span>
                  </span>
                  {owner && (
                    <span className="text-xs text-muted-foreground">
                      {owner}
                    </span>
                  )}
                  <span className="text-xs text-muted-foreground md:hidden">
                    {broker} · {file.effectiveDate || "Start unknown"}
                  </span>
                  <div className="mt-1 flex flex-col gap-1.5 sm:hidden">
                    {status}
                    <span className="text-xs text-muted-foreground">
                      {action}
                    </span>
                  </div>
                </div>
              </TableCell>
              <TableCell className="hidden xl:table-cell">
                <span className="font-medium">{file.coverage}</span>
                <div className="mt-1 max-w-56 text-[0.8125rem] leading-[1.125rem] text-balance whitespace-normal text-muted-foreground">
                  {file.industry || "Operations unknown"}
                </div>
              </TableCell>
              <TableCell className="hidden md:table-cell">
                <div className="max-w-40 truncate font-medium">{broker}</div>
                <div className="mt-1 text-[0.8125rem] leading-[1.125rem] text-muted-foreground">
                  {file.effectiveDate || "Start unknown"}
                </div>
              </TableCell>
              <TableCell className="hidden max-w-52 whitespace-normal sm:table-cell">
                {status}
                <p className="mt-1 text-[0.8125rem] leading-[1.125rem] wrap-anywhere text-muted-foreground">
                  {action}
                </p>
              </TableCell>
              <TableCell className="pr-1 align-top min-[440px]:align-middle sm:pr-5">
                <div className="flex flex-col items-center gap-2 pt-2 min-[440px]:flex-row min-[440px]:justify-between min-[440px]:pt-0">
                  <span className="text-sm text-muted-foreground tabular-nums">
                    {received}
                  </span>
                  <Button
                    variant="ghost"
                    size="icon-sm"
                    aria-label={"Review " + file.name + " · " + file.id}
                    aria-haspopup="dialog"
                    onClick={(event) => {
                      event.stopPropagation()
                      open(file.id)
                    }}
                  >
                    <ChevronRight />
                  </Button>
                </div>
              </TableCell>
            </TableRow>
          )
        })}
      </TableBody>
    </Table>
  )
}

export function Inbox({
  staff,
  view,
  initial,
}: {
  staff?: StaffSession
  view: View
  initial: Imported[]
}) {
  const [history, setHistory] = useState(false)
  const [query, setQuery] = useState("")
  const operator = viewStaff(view, staff)
  const start =
    view === "senior" ? "referrals" : view === "underwriter" ? "ready" : "all"
  const [tab, setTab] = useState(() =>
    staff &&
    typeof window !== "undefined" &&
    window.location.hash.startsWith("#gmail-")
      ? "mail"
      : start
  )
  const [previousView, setPreviousView] = useState(view)
  const [practice, setPractice] = useState<Record<string, Decision>>({})
  const [oldest, setOldest] = useState(true)
  const [selected, setSelected] = useState<string | null>(null)
  const [notes, setNotes] = useState<Record<string, Verification>>({})
  const [imports, setImports] = useState<Imported[]>(initial)
  const [day, setDay] = useState(() => easternDay())
  useEffect(() => {
    if (!staff) return
    const update = () => setDay(easternDay())
    const timer = window.setInterval(update, 60000)
    window.addEventListener("focus", update)
    return () => {
      window.clearInterval(timer)
      window.removeEventListener("focus", update)
    }
  }, [staff])
  if (previousView !== view) {
    setPreviousView(view)
    setTab(start)
    setQuery("")
    setSelected(null)
  }
  const cases: Case[] = [
    ...imports.map(prepareImport),
    ...(staff
      ? []
      : samples.map((sample) => prepare(sample, notes[sample.id]))),
  ].map((file) => ({
    ...file,
    decision: staff ? file.imported?.remote?.decision : practice[file.id],
    expired:
      !!staff && expiredReferral(file, file.imported?.remote?.decision, day),
  }))
  const current = cases.find((row) => row.id === selected)
  const openCases = cases.filter((row) => !row.decision)
  const referrals = cases.filter(
    (row) => outcome(row.decision)?.action === "refer"
  )
  const expiredCount = referrals.filter((row) => row.expired).length
  const decided = cases.filter(
    (row) => row.decision && outcome(row.decision)?.action !== "refer"
  )
  const decisionTime = (row: Case) =>
    Date.parse(outcome(row.decision)?.at ?? "")
  const groups = [
    {
      id: "all",
      name: staff ? "Open" : "All submissions",
      icon: InboxIcon,
      rows: openCases,
    },
    {
      id: "held",
      name: "Needs attention",
      icon: CircleAlert,
      rows: openCases.filter((row) => row.held),
    },
    {
      id: "ready",
      name: "Ready for review",
      icon: CircleCheckBig,
      rows: openCases.filter((row) => !row.held),
    },

    {
      id: "referrals",
      name: "Referrals",
      icon: Forward,
      rows: referrals,
    },
    {
      id: "decided",
      name: "Decisions",
      icon: FileCheck2,
      rows: decided,
    },
  ]
  const panel = tab === "mine" || tab === "alerts" ? tab : "operations"
  const operations = !!staff && tab === panel
  const monitoring = !!staff && tab === "workflows"
  const navigation = staff
    ? [
        {
          id: "operations",
          name: "Operations",
          icon: ChartNoAxesCombined,
          rows: [],
        },
        { id: "mine", name: "My cases", icon: ListChecks, rows: [] },
        ...groups,
        { id: "mail", name: "Broker mail", icon: Mail, rows: [] },
        { id: "alerts", name: "Notifications", icon: Bell, rows: [] },
        { id: "workflows", name: "Workflows", icon: Workflow, rows: [] },
      ]
    : groups
  const needle = query.trim().toLowerCase()
  const currentGroup = navigation.find((group) => group.id === tab) ?? groups[0]
  const selectGroup = (id: string) => {
    setTab(id)
    setQuery("")
  }
  const result = currentGroup.rows
    .filter((row) =>
      [
        row.id,
        row.name,
        row.industry,
        row.expired ? "loss report expired" : "",
        row.action,
        row.decision ? decisionLabels[outcome(row.decision)!.action] : "",
        reviewerName(row.decision) ?? "",
        row.imported?.remote
          ? (ownerLabel(
              row.imported.remote.assignments?.at(-1),
              row.decision
            ) ?? "")
          : "",
        row.decision?.actor ?? "",
        row.coverage,
        row.imported?.reference ?? "",
        row.sender,
      ].some((value) => value.toLowerCase().includes(needle))
    )
    .sort((a, b) =>
      tab === "referrals"
        ? decisionTime(a) - decisionTime(b)
        : tab === "decided"
          ? decisionTime(b) - decisionTime(a)
          : (oldest ? 1 : -1) *
            (b.ageHours - a.ageHours ||
              (a.imported?.receivedAt ?? "").localeCompare(
                b.imported?.receivedAt ?? ""
              ))
    )
  const mobileQueue = (
    <div className="lg:hidden">
      <DropdownMenu>
        <DropdownMenuTrigger
          render={
            <Button
              variant="outline"
              aria-label={"Queue · " + currentGroup.name}
            />
          }
        >
          <currentGroup.icon data-icon="inline-start" />
          {currentGroup.name}
          <ChevronDown data-icon="inline-end" />
        </DropdownMenuTrigger>
        <DropdownMenuContent align="start" className="w-60">
          <DropdownMenuRadioGroup
            value={tab}
            onValueChange={(value) => selectGroup(String(value))}
          >
            {navigation.map(({ id, name, icon: Icon, rows }) => (
              <DropdownMenuRadioItem value={id} key={id} closeOnClick>
                <Icon />
                {name}
                {groups.some((group) => group.id === id) && (
                  <span className="ml-auto text-xs tabular-nums">
                    {rows.length}
                  </span>
                )}
              </DropdownMenuRadioItem>
            ))}
          </DropdownMenuRadioGroup>
        </DropdownMenuContent>
      </DropdownMenu>
    </div>
  )
  const showRecord = (file: Imported, showHistory = false) => {
    setImports((previous) => [
      file,
      ...previous.filter((f) => f.id !== file.id),
    ])
    setHistory(showHistory)
    setSelected(file.id)
  }
  const reset = () => {
    setQuery("")
    setTab("all")
  }

  return (
    <div className="flex flex-col gap-6 sm:gap-8">
      <Tabs
        orientation="vertical"
        value={tab}
        onValueChange={(value) => selectGroup(String(value))}
        className="min-w-0 flex-col gap-6"
      >
        <aside className="queue-navigation fixed inset-y-0 left-0 hidden w-56 flex-col overflow-y-auto border-r border-sidebar-border bg-sidebar px-3 py-5 text-sidebar-foreground lg:flex">
          <div className="px-3">
            <Brand />
          </div>
          <div className="mt-10 mb-3 px-3 text-[0.6875rem] font-medium tracking-[.07em] text-muted-foreground uppercase">
            Submissions
          </div>
          <TabsList aria-label="Submission stage" className="shrink-0">
            {navigation.map(({ id, name, icon: Icon, rows }) => (
              <TabsTrigger value={id} key={id} aria-label={name}>
                <Icon />
                {id === "all" && staff ? "Open cases" : name}
                {groups.some((group) => group.id === id) && (
                  <span className="ml-auto text-xs text-muted-foreground tabular-nums">
                    {rows.length}
                  </span>
                )}
              </TabsTrigger>
            ))}
          </TabsList>
        </aside>
        {operations ? (
          <TabsContent key={panel} value={panel} className="min-w-0">
            <OperationsDashboard
              mode={panel}
              open={showRecord}
              reviewing={!!current}
              workflows={() => selectGroup("workflows")}
            >
              {mobileQueue}
            </OperationsDashboard>
          </TabsContent>
        ) : staff && tab === "mail" ? (
          <TabsContent className="min-w-0" value="mail">
            <BrokerMail
              admin={!!staff.administrator}
              role={operator.role}
              open={showRecord}
              reviewing={!!current}
            >
              {mobileQueue}
            </BrokerMail>
          </TabsContent>
        ) : monitoring ? (
          <TabsContent value="workflows" className="min-w-0">
            <WorkflowMonitor query={query} open={showRecord}>
              <SearchBox query={query} change={setQuery} />
              {mobileQueue}
            </WorkflowMonitor>
          </TabsContent>
        ) : (
          <>
            <div className="flex flex-wrap items-center justify-between gap-5">
              <div className="flex flex-col gap-2">
                <h1 className="workspace-heading">
                  {tab === "all" ? "Submission inbox" : currentGroup.name}
                </h1>
                <p className="text-sm leading-relaxed text-muted-foreground">
                  {operator.role === "compliance"
                    ? views[view] + " view · Read only for your account"
                    : !staff
                      ? "Synthetic cases · Changes last until refresh"
                      : tab === "referrals"
                        ? "Pending independent review, oldest first"
                        : tab === "decided"
                          ? "Final outcomes, most recent first"
                          : tab === "held"
                            ? "Cases with missing or conflicting evidence"
                            : tab === "ready"
                              ? "Complete evidence, awaiting an underwriter"
                              : "Commercial property and general liability"}
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <Button
                  variant="outline"
                  disabled={!result.length}
                  onClick={() => setSelected(result[0].id)}
                >
                  <span className="hidden sm:inline">
                    {tab === "decided" ? "View latest" : "Review next"}
                  </span>
                  <span className="sm:hidden">Review</span>
                  <ArrowRight data-icon="inline-end" />
                </Button>
                {operator.role === "assistant" && (
                  <IntakeDialog
                    connected={!!staff}
                    previous={imports}
                    onCreate={(record) => {
                      setImports((previous) => [record, ...previous])
                      reset()
                      setSelected(record.id)
                    }}
                  />
                )}
              </div>
            </div>
            {expiredCount > 0 && tab !== "referrals" && (
              <Alert variant="attention">
                <CircleAlert />
                <AlertTitle>
                  {expiredCount === 1
                    ? "One referral needs a new loss report"
                    : expiredCount + " referrals need new loss reports"}
                </AlertTitle>
                <AlertDescription>
                  <Button
                    variant="link"
                    size="sm"
                    className="px-0"
                    onClick={() => {
                      setTab("referrals")
                      setQuery("loss report expired")
                    }}
                  >
                    View expired referrals
                  </Button>
                </AlertDescription>
              </Alert>
            )}
            <section className="min-w-0">
              <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
                <SearchBox query={query} change={setQuery} />
                <span
                  className="order-1 text-sm text-muted-foreground tabular-nums lg:order-none"
                  role="status"
                >
                  {needle ? result.length + " of " : ""}
                  {currentGroup.rows.length}{" "}
                  {currentGroup.rows.length === 1
                    ? "submission"
                    : "submissions"}
                </span>
                {mobileQueue}
              </div>
              {groups.map((group) => (
                <TabsContent
                  key={group.id}
                  value={group.id}
                  className="overflow-hidden rounded-lg border"
                >
                  <div className="min-w-0">
                    {result.length ? (
                      <Queue
                        rows={result}
                        oldest={oldest}
                        reverse={() => setOldest(!oldest)}
                        open={setSelected}
                      />
                    ) : (
                      <Empty className="min-h-72">
                        <EmptyHeader>
                          <EmptyMedia variant="icon">
                            <SearchX />
                          </EmptyMedia>
                          <EmptyTitle>
                            {needle
                              ? "No matching submissions"
                              : "No submissions at this stage"}
                          </EmptyTitle>
                          <EmptyDescription>
                            {needle
                              ? "Try a business name, industry or submission ID."
                              : "There are no cases here right now."}
                          </EmptyDescription>
                        </EmptyHeader>
                        <EmptyContent>
                          <Button variant="outline" onClick={reset}>
                            {staff
                              ? "Show open submissions"
                              : "Show all submissions"}
                          </Button>
                        </EmptyContent>
                      </Empty>
                    )}
                  </div>
                </TabsContent>
              ))}
            </section>
          </>
        )}
      </Tabs>
      <Sheet
        open={!!current}
        onOpenChange={(open) => {
          if (!open) setSelected(null)
        }}
      >
        {current && (
          <SubmissionReview
            initialTab={monitoring ? (history ? "history" : "agent") : "review"}
            key={current.imported?.remote?.reviewId ?? current.id}
            file={current}
            role={operator.role}
            operator={operator}
            decision={current.decision}
            expired={current.expired}
            onDecided={(decision) => {
              if (!staff)
                setPractice((previous) => ({
                  ...previous,
                  [current.id]: decision,
                }))
              else
                setImports((previous) =>
                  previous.map((row) =>
                    row.id === current.id && row.remote
                      ? { ...row, remote: { ...row.remote, decision } }
                      : row
                  )
                )
              setQuery("")
              setTab(
                outcome(decision)?.action === "refer" ? "referrals" : "decided"
              )
            }}
            onSaved={(updated) => {
              setImports((previous) =>
                previous.map((row) => (row.id === updated.id ? updated : row))
              )
              if (current.expired) {
                setQuery("")
                setTab("referrals")
              }
            }}
            onVerify={(entry) =>
              setNotes((previous) => ({ ...previous, [current.id]: entry }))
            }
          />
        )}
      </Sheet>
    </div>
  )
}
