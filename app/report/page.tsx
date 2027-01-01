"use client"
import { useEffect, useState } from "react"
import { Printer } from "lucide-react"
import type { CaseReport } from "@/lib/report"
import { loadReport } from "@/lib/workspace-client"
import { Button } from "@/components/ui/button"
import { Badge } from "@/components/ui/badge"
import { Alert, AlertTitle } from "@/components/ui/alert"

export default function ReportPage() {
  const [report, setReport] = useState<CaseReport>()
  const [error, setError] = useState(false)
  useEffect(() => {
    let active = true
    const id = window.location.hash.slice(1)
    loadReport(id)
      .then((data) => {
        if (!active) return
        document.title = "Tarnfield " + data.id + " revision " + data.revision
        setReport(data)
      })
      .catch(() => {
        if (active) setError(true)
      })
    return () => {
      active = false
    }
  }, [])
  if (error)
    return (
      <Alert className="mx-auto mt-12 max-w-lg" variant="attention">
        <AlertTitle>
          Report unavailable. Sign in and open the latest revision from the
          inbox.
        </AlertTitle>
      </Alert>
    )
  if (!report)
    return (
      <p className="p-8 text-sm" role="status">
        Preparing the underwriting report…
      </p>
    )
  return (
    <main className="mx-auto max-w-4xl px-5 py-8 text-sm leading-relaxed wrap-anywhere sm:px-10 print:max-w-none print:bg-white print:p-0 print:text-[10pt] print:leading-snug print:text-black">
      <header className="mb-6 flex break-inside-avoid flex-col gap-3 border-b pb-6 print:mb-3 print:gap-1 print:pb-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <span className="font-semibold tracking-wide text-muted-foreground print:text-gray-700">
            Tarnfield · Underwriting report
          </span>
          <Button
            size="sm"
            onClick={() => window.print()}
            className="print:hidden"
          >
            <Printer data-icon="inline-start" />
            Print or save PDF
          </Button>
        </div>
        <h1 className="text-3xl leading-tight font-semibold tracking-tight">
          {report.name}
        </h1>
        <div className="flex flex-wrap items-center gap-3">
          <Badge variant="outline" className="print:text-black">
            {report.status}
          </Badge>
          <span>
            {report.id} · {report.reference || "No reference"} · Revision{" "}
            {report.revision}
          </span>
        </div>
        <p className="text-xs text-muted-foreground print:text-gray-700">
          Synthetic pilot · Internal use only · Generated {report.generated}
        </p>
      </header>
      {report.sections.map((group) => (
        <section key={group.title} className="mb-7 print:mb-4">
          <h2 className="break-after-avoid border-b border-foreground/25 pb-2 text-lg font-semibold tracking-tight print:pb-1 print:text-[13pt]">
            {group.title}
          </h2>
          <dl className="divide-y">
            {group.lines.map((line, i) => (
              <div
                key={i}
                className="grid break-inside-avoid gap-1 py-3 sm:grid-cols-[28%_1fr] sm:gap-4 print:grid-cols-[26%_1fr] print:gap-3 print:py-1.5"
              >
                <dt className="font-medium first-letter:uppercase">
                  {line.label}
                </dt>
                <dd className="min-w-0 whitespace-pre-wrap">
                  {line.value}
                  {line.note && (
                    <p className="mt-1 text-xs text-muted-foreground print:mt-0 print:text-[9pt] print:text-gray-700">
                      {line.note}
                    </p>
                  )}
                </dd>
              </div>
            ))}
          </dl>
        </section>
      ))}
    </main>
  )
}
