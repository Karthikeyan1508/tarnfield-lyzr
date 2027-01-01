"use client"

import { useState } from "react"
import { ChevronDown, UserRound } from "lucide-react"
import { Button } from "@/components/ui/button"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
  DialogHeader,
  DialogTrigger,
  DialogClose,
  DialogFooter,
} from "@/components/ui/dialog"
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuTrigger,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
} from "@/components/ui/dropdown-menu"
import { Field, FieldGroup, FieldLabel } from "@/components/ui/field"
import { Textarea } from "@/components/ui/textarea"
import {
  assignCase,
  WorkspaceRequestError,
  type StaffSession,
} from "@/lib/workspace-client"
import { ownerLabel } from "@/lib/ownership"
import { roleTitles } from "@/lib/decisions"
import type { Imported } from "@/lib/intake/model"

type Props = {
  remote: NonNullable<Imported["remote"]>
  name: string
  operator: StaffSession
  onSaved: (record: Imported) => void
}

export function CaseOwner({ remote, name, operator, onSaved }: Props) {
  const [open, setOpen] = useState(false)
  const [target, setTarget] = useState("")
  const [reason, setReason] = useState("")
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState("")
  const last = remote.assignments?.at(-1)
  const current = last?.ownerId
  const claim = operator.role === "underwriter" && !current
  const canChange =
    ["assistant", "senior", "cuo"].includes(operator.role) ||
    claim ||
    (operator.role === "underwriter" && current === operator.id)
  const options = (operator.owners ?? []).filter(
    (person) => person.id !== current && (!claim || person.id === operator.id)
  )
  const label = claim ? "Claim case" : current ? "Reassign case" : "Assign case"
  const selected = options.find((person) => person.id === target)
  const release = !!current && target === "release"
  const valid = (release || !!selected) && !!reason.trim()
  async function save() {
    if (!valid || busy) return
    setBusy(true)
    setError("")
    try {
      const updated = await assignCase(
        remote.reviewId,
        last?.id ?? null,
        selected?.id ?? null,
        reason
      )
      setOpen(false)
      onSaved(updated)
    } catch (err) {
      setError(
        err instanceof WorkspaceRequestError
          ? err.message
          : "Save unconfirmed. Refresh the inbox before trying again."
      )
    } finally {
      setBusy(false)
    }
  }
  return (
    <div className="mb-6 flex flex-wrap items-center justify-between gap-3 rounded-lg border bg-muted/30 p-4">
      <div className="flex min-w-0 items-center gap-3">
        <UserRound className="size-4 shrink-0 text-muted-foreground" />
        <div className="flex flex-col gap-1">
          <span className="text-xs text-muted-foreground">Case owner</span>
          <span className="text-sm font-medium wrap-anywhere">
            {ownerLabel(last)}
          </span>
        </div>
      </div>
      {canChange && (
        <Dialog
          open={open}
          onOpenChange={(next) => {
            if (busy) return
            if (next) {
              setReason("")
              setTarget(claim ? operator.id : "")
              setError("")
            }
            setOpen(next)
          }}
        >
          <DialogTrigger render={<Button size="sm" variant="outline" />}>
            {label}
          </DialogTrigger>
          <DialogContent className="max-h-[92dvh] overflow-y-auto">
            <DialogHeader>
              <DialogTitle>{label}</DialogTitle>
              <DialogDescription className="wrap-anywhere">
                {name} · {ownerLabel(last)}
              </DialogDescription>
            </DialogHeader>
            <form
              className="flex flex-col gap-6"
              onSubmit={(e) => {
                e.preventDefault()
                void save()
              }}
            >
              <FieldGroup>
                <Field>
                  <FieldLabel htmlFor="next-owner">New owner</FieldLabel>
                  <DropdownMenu>
                    <DropdownMenuTrigger
                      render={
                        <Button
                          type="button"
                          id="next-owner"
                          variant="outline"
                          className="h-auto min-h-9 w-full justify-between text-left wrap-anywhere whitespace-normal"
                          disabled={busy}
                        />
                      }
                    >
                      {release
                        ? "Return to unassigned"
                        : selected
                          ? selected.name + " · " + roleTitles[selected.role]
                          : "Choose underwriting staff"}
                      <ChevronDown data-icon="inline-end" />
                    </DropdownMenuTrigger>
                    <DropdownMenuContent
                      align="start"
                      className="max-w-[calc(100vw-3rem)]"
                    >
                      <DropdownMenuRadioGroup
                        value={target}
                        onValueChange={setTarget}
                      >
                        {options.map((person) => (
                          <DropdownMenuRadioItem
                            key={person.id}
                            value={person.id}
                            closeOnClick
                            className="wrap-anywhere"
                          >
                            {person.name} · {roleTitles[person.role]}
                          </DropdownMenuRadioItem>
                        ))}
                        {current && (
                          <DropdownMenuRadioItem value="release" closeOnClick>
                            Return to unassigned
                          </DropdownMenuRadioItem>
                        )}
                      </DropdownMenuRadioGroup>
                    </DropdownMenuContent>
                  </DropdownMenu>
                  {!options.length && !current && (
                    <p className="text-sm text-muted-foreground">
                      No eligible staff available. Refresh the inbox.
                    </p>
                  )}
                </Field>
                <Field>
                  <FieldLabel htmlFor="handoff">Assignment reason</FieldLabel>
                  <Textarea
                    id="handoff"
                    required
                    maxLength={1600}
                    disabled={busy}
                    value={reason}
                    onChange={(e) => setReason(e.target.value)}
                    placeholder="What needs attention and why?"
                  />
                  <p className="text-xs leading-relaxed text-muted-foreground">
                    The reason is saved in History. Underwriting authority stays
                    unchanged.
                  </p>
                </Field>
              </FieldGroup>
              {error && (
                <p role="alert" className="text-sm text-destructive">
                  {error}
                </p>
              )}
              <DialogFooter>
                <DialogClose
                  render={
                    <Button variant="outline" type="button" disabled={busy} />
                  }
                >
                  Cancel
                </DialogClose>
                <Button type="submit" disabled={!valid || busy}>
                  {busy
                    ? "Saving…"
                    : release
                      ? "Release case"
                      : "Save assignment"}
                </Button>
              </DialogFooter>
            </form>
          </DialogContent>
        </Dialog>
      )}
    </div>
  )
}
