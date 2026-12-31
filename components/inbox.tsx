"use client"

import { useEffect, useRef, useState } from "react"
import {
  ArrowDown,
  ArrowRight,
  ArrowUp,
  ChevronRight,
  FlaskConical,
  Search,
  SearchX,
  X,
} from "lucide-react"
import {
  decisionLabels,
  outcome,
  reviewerName,
  type Decision,
} from "@/lib/decisions"
import { views, viewStaff, type View } from "@/lib/workspace-views"
import type { StaffSession } from "@/lib/workspace-client"
import { IntakeDialog } from "@/components/intake-dialog"
import type { Imported } from "@/lib/intake/model"
import { CaseStatus, IndustryMark } from "@/components/case-labels"
import { SubmissionReview } from "@/components/submission-review"
import { Badge } from "@/components/ui/badge"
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
    <InputGroup className="md:w-64">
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
          <Kbd>/</Kbd>
        )}
      </InputGroupAddon>
    </InputGroup>
  )
}

type Case = Submission & { decision?: Decision | null }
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
      <TableHeader className="bg-muted/60">
        <TableRow>
          <TableHead className="pl-4 sm:pl-6">Applicant</TableHead>
          <TableHead className="hidden lg:table-cell">
            Broker · Policy start
          </TableHead>
          <TableHead className="hidden sm:table-cell">Status</TableHead>
          <TableHead className="hidden md:table-cell">
            {pending ? "Assigned to" : decided ? "Reviewer" : "Next step"}
          </TableHead>
          <TableHead
            className="w-20"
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
                size="sm"
                className="-ml-2"
                onClick={reverse}
                title={oldest ? "Show newest first" : "Show oldest first"}
              >
                {rows.some((row) => row.imported?.remote) ? "Received" : "Age"}{" "}
                <Arrow data-icon="inline-end" />
              </Button>
            )}
          </TableHead>
          <TableHead className="w-12 pr-4 sm:pr-6">
            <span className="sr-only">Review</span>
          </TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {rows.map((file) => (
          <TableRow
            key={file.id}
            className="cursor-pointer focus-within:bg-muted/60"
            onClick={() => open(file.id)}
          >
            <TableCell className="py-4 pl-4 whitespace-normal sm:py-5 sm:pl-6">
              <div className="flex items-center gap-3">
                <span className="hidden min-[396px]:block">
                  <IndustryMark industry={file.industry} />
                </span>
                <div className="flex min-w-0 flex-col items-start gap-1">
                  <span className="font-semibold tracking-tight wrap-anywhere">
                    {file.name}
                  </span>
                  <span className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-muted-foreground">
                    <span className="font-mono">{file.id}</span>
                    <span className="inline-flex items-center gap-2">
                      <span aria-hidden>·</span>
                      {file.files.length +
                        (file.imported && file.confirmation ? 1 : 0) +
                        (file.verified ? file.replyFiles.length : 0)}{" "}
                      files · {file.coverage}
                    </span>
                  </span>
                  <span className="text-xs text-muted-foreground lg:hidden">
                    {file.sender.split("<")[0] || "Unknown broker"} ·{" "}
                    {file.effectiveDate || "Start unknown"}
                  </span>
                  <span className="mt-1 sm:hidden">
                    <CaseStatus held={file.held} decision={file.decision} />
                  </span>
                  <span className="text-xs text-muted-foreground md:hidden">
                    {reviewerName(file.decision) ?? file.action}
                  </span>
                </div>
              </div>
            </TableCell>
            <TableCell className="hidden lg:table-cell">
              <div className="max-w-48 truncate font-medium">
                {file.sender.split("<")[0] || "Unknown broker"}
              </div>
              <div className="mt-1 text-xs text-muted-foreground">
                {file.effectiveDate || "Start unknown"}
              </div>
            </TableCell>
            <TableCell className="hidden sm:table-cell">
              <CaseStatus held={file.held} decision={file.decision} />
            </TableCell>
            <TableCell className="hidden whitespace-normal md:table-cell">
              {reviewerName(file.decision) ?? file.action}
            </TableCell>
            <TableCell className="text-muted-foreground tabular-nums">
              {file.decision || file.imported?.remote
                ? new Date(
                    outcome(file.decision)?.at ??
                      file.imported?.receivedAt ??
                      ""
                  ).toLocaleDateString("en-US", {
                    month: "short",
                    day: "numeric",
                  })
                : file.imported
                  ? "New"
                  : file.ageHours + "h"}
            </TableCell>
            <TableCell className="pr-3 sm:pr-5">
              <Button
                variant="ghost"
                size="icon-sm"
                aria-label={"Review " + file.name}
                aria-haspopup="dialog"
                onClick={(e) => {
                  e.stopPropagation()
                  open(file.id)
                }}
              >
                <ChevronRight />
              </Button>
            </TableCell>
          </TableRow>
        ))}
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
  const [query, setQuery] = useState("")
  const operator = viewStaff(view, staff)
  const start =
    view === "senior" ? "referrals" : view === "underwriter" ? "ready" : "all"
  const [tab, setTab] = useState(start)
  const [previousView, setPreviousView] = useState(view)
  const [practice, setPractice] = useState<Record<string, Decision>>({})
  const [oldest, setOldest] = useState(true)
  const [selected, setSelected] = useState<string | null>(null)
  const [notes, setNotes] = useState<Record<string, Verification>>({})
  const [imports, setImports] = useState<Imported[]>(initial)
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
  }))
  const current = cases.find((row) => row.id === selected)
  const openCases = cases.filter((row) => !row.decision)
  const referrals = cases.filter(
    (row) => outcome(row.decision)?.action === "refer"
  )
  const decided = cases.filter(
    (row) => row.decision && outcome(row.decision)?.action !== "refer"
  )
  const decisionTime = (row: Case) =>
    Date.parse(outcome(row.decision)?.at ?? "")
  const groups = [
    {
      id: "all",
      name: staff ? "Open" : "All submissions",
      short: staff ? "Open" : "All",
      rows: openCases,
    },
    {
      id: "held",
      name: "Needs attention",
      short: "Attention",
      rows: openCases.filter((row) => row.held),
    },
    {
      id: "ready",
      name: "Ready for review",
      short: "Ready",
      rows: openCases.filter((row) => !row.held),
    },
    ...(staff || view !== "assistant" || referrals.length || decided.length
      ? [
          {
            id: "referrals",
            name: "Referrals",
            short: "Referrals",
            rows: referrals,
          },
          {
            id: "decided",
            name: "Decisions",
            short: "Decisions",
            rows: decided,
          },
        ]
      : []),
  ]
  const needle = query.trim().toLowerCase()
  const result = (groups.find((group) => group.id === tab)?.rows ?? [])
    .filter((row) =>
      [
        row.id,
        row.name,
        row.industry,
        row.action,
        row.decision ? decisionLabels[outcome(row.decision)!.action] : "",
        reviewerName(row.decision) ?? "",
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
  const reset = () => {
    setQuery("")
    setTab("all")
  }

  return (
    <div className="flex flex-col gap-7 sm:gap-9">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="flex flex-col gap-1.5">
          <h1 className="text-2xl font-semibold tracking-tight sm:text-3xl">
            Submission inbox
          </h1>
          <p className="text-sm text-muted-foreground">
            {views[view]} view ·{" "}
            {operator.role === "compliance"
              ? "Read only for your account"
              : staff
                ? "Shared inbox"
                : "Sample workspace · Changes last until refresh"}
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
      <Tabs
        value={tab}
        onValueChange={(value) => setTab(String(value))}
        className="gap-4"
      >
        <div className="flex flex-col-reverse justify-between gap-4 lg:flex-row lg:items-center">
          <TabsList
            aria-label="Submission stage"
            className="max-w-full min-w-0 justify-start overflow-x-auto sm:w-fit"
          >
            {groups.map((group) => (
              <TabsTrigger
                value={group.id}
                key={group.id}
                aria-label={group.name}
              >
                <span className="hidden sm:inline">{group.name}</span>
                <span className="sm:hidden">{group.short}</span>
                <Badge variant="secondary" className="hidden sm:inline-flex">
                  {group.rows.length}
                </Badge>
              </TabsTrigger>
            ))}
          </TabsList>
          <SearchBox query={query} change={setQuery} />
        </div>
        {groups.map((group) => (
          <TabsContent key={group.id} value={group.id}>
            <div className="overflow-hidden rounded-xl border bg-card shadow-xs">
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
                      {staff ? "Show open submissions" : "Show all submissions"}
                    </Button>
                  </EmptyContent>
                </Empty>
              )}
              <div className="flex flex-wrap items-center justify-between gap-2 border-t px-4 py-3.5 text-xs text-muted-foreground sm:px-6">
                <span role="status">
                  Showing {result.length} of {cases.length} submissions
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <FlaskConical className="size-3.5" />
                  {staff
                    ? "Shared inbox"
                    : imports.length
                      ? "Session only"
                      : "Sample data"}
                </span>
              </div>
            </div>
          </TabsContent>
        ))}
      </Tabs>
      <Sheet
        open={!!current}
        onOpenChange={(open) => {
          if (!open) setSelected(null)
        }}
      >
        {current && (
          <SubmissionReview
            key={current.imported?.remote?.reviewId ?? current.id}
            file={current}
            role={operator.role}
            operator={operator}
            decision={current.decision}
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
            onSaved={(updated) =>
              setImports((previous) =>
                previous.map((row) => (row.id === updated.id ? updated : row))
              )
            }
            onVerify={(entry) =>
              setNotes((previous) => ({ ...previous, [current.id]: entry }))
            }
          />
        )}
      </Sheet>
    </div>
  )
}
