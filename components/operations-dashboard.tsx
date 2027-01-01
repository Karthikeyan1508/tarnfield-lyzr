"use client"

import { ExportMenu } from "@/components/export-menu"
import { reportNotice } from "@/lib/ownership"
import { useEffect, useRef, useState, type ReactNode } from "react"
import {
  ArrowUpRight,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  RefreshCw,
  TriangleAlert,
} from "lucide-react"
import {
  Bar,
  BarChart,
  CartesianGrid,
  Pie,
  PieChart,
  XAxis,
  YAxis,
} from "recharts"
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import {
  Card,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
} from "@/components/ui/card"
import {
  ChartContainer,
  ChartTooltip,
  ChartTooltipContent,
} from "@/components/ui/chart"
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu"
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table"
import {
  caseFilters,
  pageSize,
  type CaseFilter,
  type Operations,
} from "@/lib/operations"
import {
  loadOperations,
  workflowCase,
  WorkspaceRequestError,
} from "@/lib/workspace-client"
import type { Imported } from "@/lib/intake/model"

const dayLabel = new Intl.DateTimeFormat("en-US", {
  month: "short",
  day: "numeric",
  timeZone: "UTC",
})
const money = new Intl.NumberFormat("en-US", {
  style: "currency",
  currency: "USD",
  maximumFractionDigits: 0,
})
function duration(seconds: number | null) {
  if (seconds === null) return "—"
  if (seconds < 60) return seconds + "s"
  if (seconds < 3600)
    return Math.floor(seconds / 60) + "m " + (seconds % 60) + "s"
  if (seconds < 86400)
    return (
      Math.floor(seconds / 3600) +
      "h " +
      Math.floor((seconds % 3600) / 60) +
      "m"
    )
  return (
    Math.floor(seconds / 86400) +
    "d " +
    Math.floor((seconds % 86400) / 3600) +
    "h"
  )
}
function Choice<T extends string>({
  value,
  options,
  label,
  onChange,
}: {
  value: T
  options: Record<T, string>
  label: string
  onChange: (value: T) => void
}) {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        render={
          <Button
            variant="outline"
            size="sm"
            aria-label={label + " · " + options[value]}
          />
        }
      >
        {options[value]}
        <ChevronDown data-icon="inline-end" />
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end">
        <DropdownMenuRadioGroup
          value={value}
          onValueChange={(v) => onChange(v as T)}
        >
          {Object.entries<string>(options).map(([id, name]) => (
            <DropdownMenuRadioItem key={id} value={id} closeOnClick>
              {name}
            </DropdownMenuRadioItem>
          ))}
        </DropdownMenuRadioGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  )
}

const series = { received: "Submissions", seconds: "Turnaround" }
function Activity({ days }: { days: Operations["days"] }) {
  const [range, setRange] = useState<"7" | "14" | "30">("7")
  const [metric, setMetric] = useState<keyof typeof series>("received")
  const shown = days
    .slice(-Number(range))
    .map((row) => ({ ...row, label: dayLabel.format(new Date(row.day)) }))
  const volume = metric === "received"
  return (
    <Card className="min-w-0">
      <CardHeader>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <CardTitle>Daily activity</CardTitle>
          <div className="flex flex-wrap gap-2">
            <Choice
              label="Metric"
              value={metric}
              options={series}
              onChange={setMetric}
            />
            <Choice
              label="Period"
              value={range}
              options={{ 7: "7 days", 14: "14 days", 30: "30 days" }}
              onChange={setRange}
            />
          </div>
        </div>
        <CardDescription>
          {volume
            ? "New submissions by receipt date"
            : "Average time from receipt by decision date"}{" "}
          · ET
        </CardDescription>
      </CardHeader>
      <CardContent>
        {shown.some((row) =>
          volume ? row.received > 0 : row.seconds !== null
        ) ? (
          <ChartContainer
            className="h-44 w-full"
            aria-label={series[metric] + " by day"}
            config={{
              received: { label: "Submissions", color: "var(--brand)" },
              seconds: { label: "Turnaround", color: "var(--ocean)" },
            }}
          >
            <BarChart
              accessibilityLayer
              data={shown}
              margin={{ left: 0, right: 4, top: 6 }}
            >
              <CartesianGrid vertical={false} />
              <XAxis
                dataKey="label"
                tickLine={false}
                axisLine={false}
                tickMargin={10}
                minTickGap={12}
              />
              <YAxis
                allowDecimals={false}
                width={volume ? 26 : 58}
                tickLine={false}
                axisLine={false}
                tickFormatter={volume ? undefined : duration}
              />
              <ChartTooltip
                cursor={false}
                content={
                  <ChartTooltipContent
                    formatter={volume ? undefined : (v) => duration(Number(v))}
                  />
                }
              />
              <Bar
                dataKey={metric}
                fill={"var(--color-" + metric + ")"}
                maxBarSize={42}
                radius={[5, 5, 0, 0]}
                isAnimationActive={false}
              />
            </BarChart>
          </ChartContainer>
        ) : (
          <p className="flex h-44 items-center justify-center text-muted-foreground">
            {volume ? "No submissions" : "No final decisions"} in this period.
          </p>
        )}
        <ul className="sr-only">
          {shown.map((d) => (
            <li key={d.day}>
              {d.day} · {volume ? d.received : duration(d.seconds)}
            </li>
          ))}
        </ul>
      </CardContent>
    </Card>
  )
}

type SelectGroup = (value: CaseFilter) => void
function Decisions({
  data,
  select,
}: {
  data: Operations
  select: SelectGroup
}) {
  const total = data.quote + data.decline
  const parts = (["quote", "decline"] as const).map((key) => ({
    key,
    value: data[key],
    fill: "var(--color-" + key + ")",
  }))
  return (
    <Card className="min-w-0">
      <CardHeader>
        <CardTitle>Final decisions</CardTitle>
        <CardDescription>Includes resolved referrals</CardDescription>
      </CardHeader>
      <CardContent>
        <div className="flex flex-wrap items-center justify-evenly gap-3">
          <div className="relative size-32">
            <ChartContainer
              className="size-full"
              config={{
                quote: { label: "Quote recorded", color: "var(--ready)" },
                decline: { label: "Declined", color: "var(--chart-5)" },
              }}
            >
              <PieChart>
                <Pie
                  data={
                    total
                      ? parts
                      : [{ key: "empty", value: 1, fill: "var(--muted)" }]
                  }
                  dataKey="value"
                  nameKey="key"
                  strokeWidth={2}
                  stroke="var(--card)"
                  innerRadius={43}
                  outerRadius={61}
                  startAngle={90}
                  endAngle={-270}
                  isAnimationActive={false}
                />
              </PieChart>
            </ChartContainer>
            <div className="pointer-events-none absolute inset-0 grid place-items-center font-heading text-3xl font-semibold tabular-nums">
              {total}
            </div>
          </div>
          <div className="flex min-w-40 flex-1 flex-col gap-1">
            {parts.map(({ key, value }) => (
              <Button
                key={key}
                size="sm"
                variant="ghost"
                className="justify-start"
                onClick={() => select(key)}
              >
                <span
                  className="mr-1 size-2.5 rounded-full"
                  style={{
                    background:
                      key === "quote" ? "var(--ready)" : "var(--chart-5)",
                  }}
                />
                {caseFilters[key]}
                <span className="ml-auto tabular-nums">{value}</span>
              </Button>
            ))}
          </div>
        </div>
      </CardContent>
      <CardFooter className="mt-auto justify-between gap-2 border-t">
        <span className="text-muted-foreground">Avg. receipt to decision</span>
        <span className="font-medium tabular-nums">
          {duration(data.turnaround)}
        </span>
      </CardFooter>
    </Card>
  )
}

function Breakdown({
  data,
  select,
  workflows,
}: {
  data: Operations
  select: SelectGroup
  workflows: () => void
}) {
  const { completed, failed, interrupted, active } = data.flows
  const ended = completed + failed + interrupted
  const amount = data.property.reduce((n, p) => n + p.amount, 0)
  return (
    <div className="grid min-w-0 gap-4 md:grid-cols-2 xl:grid-cols-3">
      <Card>
        <CardHeader>
          <CardTitle>Open property value</CardTitle>
          <CardDescription>Unresolved amounts excluded</CardDescription>
        </CardHeader>
        <CardContent>
          <p className="font-heading text-2xl font-semibold tracking-tight tabular-nums">
            {money.format(amount)}
          </p>
          {data.property.map((row) => (
            <div
              key={row.region}
              className="flex flex-wrap justify-between gap-2 tabular-nums"
            >
              <span>
                {row.region} · {row.cases} {row.cases === 1 ? "case" : "cases"}
              </span>
              <span>{money.format(row.amount)}</span>
            </div>
          ))}
        </CardContent>
        <CardFooter className="mt-auto border-t">
          <Button
            variant="link"
            size="sm"
            className="px-0"
            onClick={() => select("conflicts")}
          >
            Property conflicts ({data.conflicts})
            <ArrowUpRight data-icon="inline-end" />
          </Button>
        </CardFooter>
      </Card>
      <Card>
        <CardHeader>
          <CardTitle>Reviewer workload</CardTitle>
          <CardDescription>
            Open cases, pending referrals and final decisions
          </CardDescription>
        </CardHeader>
        <CardContent>
          {data.reviewers.length ? (
            <div className="flex flex-col gap-4">
              {data.reviewers.map((r, i) => (
                <div key={i} className="flex flex-col gap-1">
                  <span className="font-medium wrap-anywhere">{r.name}</span>
                  <span className="text-muted-foreground tabular-nums">
                    {r.owned} open · {r.pending} referred · {r.decisions}{" "}
                    decided
                  </span>
                </div>
              ))}
            </div>
          ) : (
            <p>No cases yet.</p>
          )}
        </CardContent>
        <CardFooter className="mt-auto flex-wrap gap-x-4 border-t">
          <Button
            variant="link"
            size="sm"
            className="px-0"
            onClick={() => select("unassigned")}
          >
            Unassigned ({data.unassigned})
            <ArrowUpRight data-icon="inline-end" />
          </Button>
          <Button
            variant="link"
            size="sm"
            className="px-0"
            onClick={() => select("referred")}
          >
            Referral history ({data.referred})
            <ArrowUpRight data-icon="inline-end" />
          </Button>
        </CardFooter>
      </Card>
      <Card className="md:col-span-2 xl:col-span-1">
        <CardHeader>
          <CardTitle>Lyzr SuperFlow</CardTitle>
          <CardDescription>
            Completed, failed and interrupted attempts
          </CardDescription>
        </CardHeader>
        <CardContent>
          <div className="flex flex-wrap items-center gap-2">
            <span className="font-heading text-2xl font-semibold tracking-tight tabular-nums">
              {ended
                ? ((100 * completed) / ended).toLocaleString(undefined, {
                    maximumFractionDigits: 1,
                  }) + "%"
                : "—"}
            </span>
            <span>
              {completed} of {ended} completed
            </span>
          </div>
          <p className="text-muted-foreground">
            {failed} failed · {interrupted} interrupted · {active} active
          </p>
        </CardContent>
        <CardFooter className="mt-auto border-t">
          <Button variant="link" size="sm" className="px-0" onClick={workflows}>
            View workflows
            <ArrowUpRight data-icon="inline-end" />
          </Button>
        </CardFooter>
      </Card>
    </div>
  )
}

type Props = {
  mode: "operations" | "mine" | "alerts"
  children: ReactNode
  open: (record: Imported) => void
  workflows: () => void
  reviewing: boolean
}
const totals = ["all", "held", "ready", "refer"] as const

export default function OperationsDashboard({
  mode,
  children,
  open,
  workflows,
  reviewing,
}: Props) {
  const [filter, setFilter] = useState<CaseFilter>(
    mode === "operations" ? "all" : mode
  )
  const [page, setPage] = useState(0)
  const [refresh, setRefresh] = useState(0)
  const [snapshot, setSnapshot] = useState<{
    data: Operations
    filter: CaseFilter
    page: number
    refresh: number
  }>()
  const [error, setError] = useState("")
  const [opening, setOpening] = useState("")
  const [caseError, setCaseError] = useState(false)
  const list = useRef<HTMLElement>(null)
  const active = useRef(false)
  useEffect(() => {
    active.current = true
    return () => {
      active.current = false
    }
  }, [])
  useEffect(() => {
    if (reviewing) return
    let ignore = false
    loadOperations(filter, page)
      .then((data) => {
        if (ignore) return
        if (page > 0 && !data.cases.length) {
          setPage(0)
          return
        }
        setSnapshot({ data, filter, page, refresh })
        setError("")
      })
      .catch((e) => {
        if (ignore) return
        if (
          e instanceof WorkspaceRequestError &&
          [401, 403].includes(e.status)
        ) {
          setSnapshot(undefined)
          setError("Sign in again to view operations.")
        } else setError("Operations could not be refreshed.")
      })
    return () => {
      ignore = true
    }
  }, [filter, page, refresh, reviewing])

  const data = snapshot?.data
  const loading =
    !error &&
    (!snapshot ||
      snapshot.filter !== filter ||
      snapshot.page !== page ||
      snapshot.refresh !== refresh)
  function choose(value: CaseFilter, index = 0) {
    setFilter(value)
    setPage(index)
    setError("")
    setCaseError(false)
    setRefresh((v) => v + 1)
    list.current?.focus({ preventScroll: true })
    list.current?.scrollIntoView({ block: "start" })
  }
  async function inspect(id: string) {
    if (opening) return
    setCaseError(false)
    setOpening(id)
    try {
      const record = await workflowCase(id)
      if (active.current) open(record)
    } catch {
      if (active.current) setCaseError(true)
    } finally {
      if (active.current) setOpening("")
    }
  }
  return (
    <div className="flex min-w-0 flex-col gap-5">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="flex flex-col gap-2">
          <h1 className="font-heading text-[1.625rem] leading-tight font-semibold tracking-tight sm:text-[1.875rem]">
            {mode === "operations"
              ? "Underwriting operations"
              : caseFilters[mode]}
          </h1>
          <p className="text-sm text-muted-foreground">
            {mode === "operations"
              ? "All submissions · Synthetic pilot data"
              : mode === "mine"
                ? "Open cases and pending referrals assigned to your signed-in account."
                : "Your assignments, inactive owners and loss reports expiring within seven days or already expired."}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-3">
          {children}
          {data && <ExportMenu filter={filter} disabled={loading || !!error} />}
          {data && (
            <span className="order-last w-full text-xs text-muted-foreground sm:order-none sm:w-auto">
              Updated {new Date(data.observed).toLocaleTimeString()}
            </span>
          )}
          <Button
            variant="outline"
            size="sm"
            disabled={loading}
            onClick={() => {
              setError("")
              setRefresh((v) => v + 1)
            }}
          >
            <RefreshCw data-icon="inline-start" />
            Refresh
          </Button>
        </div>
      </div>
      {error && (
        <Alert variant="attention">
          <TriangleAlert />
          <AlertTitle>{error}</AlertTitle>
          {data && (
            <AlertDescription>
              Showing the last saved snapshot. Refresh before reviewing a case.
            </AlertDescription>
          )}
        </Alert>
      )}
      {!data && loading && <p role="status">Loading operations…</p>}
      {data && snapshot && (
        <>
          {mode === "operations" && (
            <>
              <div className="grid grid-cols-2 gap-3 sm:gap-4 md:grid-cols-4">
                {totals.map((key) => (
                  <Button
                    key={key}
                    variant="outline"
                    className="h-auto min-w-0 flex-col items-stretch gap-3 p-4 sm:p-5"
                    onClick={() => choose(key)}
                  >
                    <span className="flex items-start justify-between gap-1 text-left text-sm whitespace-normal text-muted-foreground">
                      {caseFilters[key]}
                      <ArrowUpRight data-icon="inline-end" />
                    </span>
                    <span className="mt-auto text-left font-heading text-3xl leading-none font-semibold tracking-tight tabular-nums">
                      {key === "all" ? data.total : data[key]}
                    </span>
                  </Button>
                ))}
              </div>
              <div className="grid min-w-0 gap-4 xl:grid-cols-[1.45fr_1fr]">
                <Activity days={data.days} />
                <Decisions data={data} select={choose} />
              </div>
              <Breakdown data={data} select={choose} workflows={workflows} />
            </>
          )}
          <section
            ref={list}
            tabIndex={-1}
            aria-label="Case breakdown"
            className="flex min-w-0 scroll-mt-24 flex-col gap-4 outline-none"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="font-heading text-xl font-semibold tracking-tight">
                {mode === "operations"
                  ? "Submissions"
                  : "Submissions (" + data.matches + ")"}
              </h2>
              {mode === "operations" && (
                <div className="flex flex-wrap items-center gap-2">
                  <Button
                    size="sm"
                    variant="ghost"
                    onClick={() => choose("expiring")}
                  >
                    Expiring soon ({data.expiring})
                  </Button>
                  <Button
                    size="sm"
                    variant="ghost"
                    onClick={() => choose("expired")}
                  >
                    Expired loss reports ({data.expired})
                  </Button>
                  <Choice
                    label="Case group"
                    value={snapshot.filter}
                    options={caseFilters}
                    onChange={choose}
                  />
                </div>
              )}
            </div>
            {caseError && (
              <Alert variant="attention">
                <TriangleAlert />
                <AlertTitle>
                  Could not open this case. Refresh or sign in again.
                </AlertTitle>
              </Alert>
            )}
            {error && <p role="status">{error} Use Refresh above.</p>}
            <div
              aria-busy={loading}
              className="overflow-hidden rounded-xl border"
            >
              {loading ? (
                <p className="p-6 text-sm" role="status">
                  Loading submissions…
                </p>
              ) : !data.matches ? (
                <p className="p-6 text-sm" role="status">
                  {mode === "mine"
                    ? "No cases assigned to you. Only underwriting staff can own cases."
                    : mode === "alerts"
                      ? "No current notifications."
                      : "No matching submissions."}
                </p>
              ) : (
                <Table aria-label="Operations submissions">
                  <TableHeader className="bg-muted">
                    <TableRow>
                      <TableHead className="pl-4">Applicant</TableHead>
                      <TableHead className="hidden sm:table-cell">
                        Status
                      </TableHead>
                      <TableHead className="hidden lg:table-cell">
                        {snapshot.filter === "referred"
                          ? "Referral reason"
                          : "Review"}
                      </TableHead>
                      <TableHead className="hidden md:table-cell">
                        Received · ET
                      </TableHead>
                      <TableHead className="w-12">
                        <span className="sr-only">Open</span>
                      </TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {data.cases.map((row) => {
                      const warning = reportNotice(row.remaining)
                      const reason =
                        snapshot.filter === "referred" ? row.reason : null
                      const detail =
                        reason ||
                        (row.conflict
                          ? "Property value conflict"
                          : (row.reviewer ??
                            (row.stage === "refer"
                              ? "Unassigned"
                              : row.stage === "held"
                                ? "Check evidence"
                                : row.exception
                                  ? "Referral required"
                                  : row.authority === "cuo"
                                    ? "Chief underwriter"
                                    : row.authority === "senior"
                                      ? "Senior underwriter"
                                      : "Underwriter")))
                      const status = (
                        <Badge
                          variant={
                            row.stage === "held" || row.expired
                              ? "attention"
                              : row.stage === "ready" || row.stage === "quote"
                                ? "ready"
                                : "secondary"
                          }
                        >
                          {caseFilters[row.stage]}
                        </Badge>
                      )
                      return (
                        <TableRow key={row.id}>
                          <TableCell className="py-4 pl-4 whitespace-normal">
                            <div className="flex flex-col items-start gap-1 wrap-anywhere">
                              <span className="font-medium">{row.name}</span>
                              <span className="text-xs text-muted-foreground">
                                {row.id} · {row.reference || "No reference"} ·
                                Rev {row.revision}
                              </span>
                              {(row.stage === "ready" ||
                                row.stage === "held" ||
                                row.personal ||
                                row.inactive) && (
                                <span className="text-xs text-muted-foreground">
                                  {row.personal
                                    ? "Assigned to you"
                                    : row.inactive
                                      ? "Assignment unavailable · Reassign"
                                      : (row.owner ?? "Unassigned")}
                                  {row.personal && row.assigned
                                    ? " · " +
                                      new Date(
                                        row.assigned
                                      ).toLocaleDateString()
                                    : null}
                                </span>
                              )}
                              {warning && (
                                <Badge variant="attention">{warning}</Badge>
                              )}
                              <span className="sm:hidden">{status}</span>
                              <span className="text-xs text-muted-foreground lg:hidden">
                                {detail}
                              </span>
                            </div>
                          </TableCell>
                          <TableCell className="hidden sm:table-cell">
                            {status}
                          </TableCell>
                          <TableCell className="hidden max-w-72 wrap-anywhere whitespace-normal lg:table-cell">
                            {detail}
                          </TableCell>
                          <TableCell className="hidden md:table-cell">
                            {new Date(row.received).toLocaleDateString(
                              "en-US",
                              {
                                month: "short",
                                day: "numeric",
                                year: "numeric",
                                timeZone: "America/New_York",
                              }
                            )}
                          </TableCell>
                          <TableCell>
                            <Button
                              size="icon-sm"
                              variant="ghost"
                              disabled={!!opening || !!error}
                              aria-haspopup="dialog"
                              aria-label={"Review " + row.id + " " + row.name}
                              onClick={() => inspect(row.submission)}
                            >
                              <ChevronRight />
                            </Button>
                          </TableCell>
                        </TableRow>
                      )
                    })}
                  </TableBody>
                </Table>
              )}
            </div>
            <div className="flex items-center justify-between gap-2 text-sm text-muted-foreground">
              <span role="status">
                {data.matches
                  ? snapshot.page * pageSize +
                    1 +
                    "–" +
                    (snapshot.page * pageSize + data.cases.length) +
                    " of " +
                    data.matches
                  : "0 submissions"}
              </span>
              {data.matches > pageSize && (
                <div className="flex gap-2">
                  <Button
                    variant="outline"
                    size="icon-sm"
                    aria-label="Previous submissions"
                    disabled={loading || snapshot.page === 0}
                    onClick={() => choose(snapshot.filter, snapshot.page - 1)}
                  >
                    <ChevronLeft />
                  </Button>
                  <Button
                    variant="outline"
                    size="icon-sm"
                    aria-label="Next submissions"
                    disabled={
                      loading || (snapshot.page + 1) * pageSize >= data.matches
                    }
                    onClick={() => choose(snapshot.filter, snapshot.page + 1)}
                  >
                    <ChevronRight />
                  </Button>
                </div>
              )}
            </div>
          </section>
        </>
      )}
    </div>
  )
}
