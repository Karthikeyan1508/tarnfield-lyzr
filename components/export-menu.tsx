"use client"
import { useState } from "react"
import { Download } from "lucide-react"
import { Button } from "@/components/ui/button"
import {
  DropdownMenu,
  DropdownMenuTrigger,
  DropdownMenuGroup,
  DropdownMenuContent,
  DropdownMenuItem,
} from "@/components/ui/dropdown-menu"
import { downloadCSV, WorkspaceRequestError } from "@/lib/workspace-client"
import { caseFilters, type CaseFilter } from "@/lib/operations"
export function ExportMenu({
  filter,
  disabled,
}: {
  filter: CaseFilter
  disabled: boolean
}) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState("")
  async function save(kind: "submissions" | "decisions") {
    setBusy(true)
    setError("")
    try {
      await downloadCSV(kind, filter)
    } catch (err) {
      setError(
        err instanceof WorkspaceRequestError
          ? err.message
          : "Export unavailable. Refresh and try again."
      )
    } finally {
      setBusy(false)
    }
  }
  return (
    <>
      <DropdownMenu>
        <DropdownMenuTrigger
          render={
            <Button size="sm" variant="outline" disabled={busy || disabled} />
          }
        >
          <Download data-icon="inline-start" />
          {busy ? "Exporting…" : "Export CSV"}
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="max-w-[calc(100vw-2rem)]">
          <DropdownMenuGroup>
            <DropdownMenuItem onClick={() => void save("submissions")}>
              Cases · {caseFilters[filter]}
            </DropdownMenuItem>
            <DropdownMenuItem onClick={() => void save("decisions")}>
              Decision history · All cases
            </DropdownMenuItem>
          </DropdownMenuGroup>
        </DropdownMenuContent>
      </DropdownMenu>
      {error && (
        <p className="max-w-60 text-sm text-destructive" role="alert">
          {error}
        </p>
      )}
    </>
  )
}
