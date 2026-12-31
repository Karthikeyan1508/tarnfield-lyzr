"use client"

import { useState } from "react"
import { ClipboardCheck, TriangleAlert } from "lucide-react"
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert"
import { Button } from "@/components/ui/button"
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogDescription,
  DialogTitle,
  DialogFooter,
  DialogClose,
} from "@/components/ui/dialog"
import {
  Field,
  FieldGroup,
  FieldLabel,
  FieldDescription,
} from "@/components/ui/field"
import { Textarea } from "@/components/ui/textarea"
import {
  decisionLabels,
  decisionOptions,
  roleTitles,
  type Decision,
  type Reviewer,
  type ReferralEvent,
  isUnderwriter,
} from "@/lib/decisions"
import {
  submitDecision,
  submitReferral,
  type StaffSession,
} from "@/lib/workspace-client"
import { usd, type Submission } from "@/lib/submissions"
import { demoDate } from "@/reference/appetite"
import {
  DropdownMenu,
  DropdownMenuTrigger,
  DropdownMenuContent,
  DropdownMenuItem,
} from "@/components/ui/dropdown-menu"
import { ChevronDown } from "lucide-react"

const actions = {
  quote: "Quote",
  decline: "Decline",
  refer: "Refer",
  assign: "Assign reviewer",
}
const effects = {
  quote:
    "Records the choice to quote. No price is calculated or sent, and no coverage is bound.",
  decline: "Records a decline. No notice is sent to the broker.",
  refer:
    "Moves the case to Referrals for a different reviewer. Assign someone there after confirming.",
  assign:
    "Only the assigned reviewer can resolve this referral. No notification is sent.",
}

export function DecisionSummary({ decision }: { decision: Decision }) {
  return (
    <div className="flex flex-col gap-3">
      {[decision, ...decision.events].map((entry) => (
        <Alert key={"id" in entry ? entry.id : "initial"}>
          <ClipboardCheck />
          <AlertTitle>
            {"assignee" in entry
              ? "Assigned to " +
                entry.assignee +
                " · " +
                roleTitles[entry.assigneeRole]
              : ("event" in entry ? "Referral resolved · " : "") +
                decisionLabels[entry.action]}
          </AlertTitle>
          <AlertDescription>
            <p>
              {entry.actor} · {roleTitles[entry.role]} ·{" "}
              {new Date(entry.at).toLocaleString()}
            </p>
            <p className="wrap-anywhere whitespace-pre-wrap">{entry.reason}</p>
            {"action" in entry && entry.action !== "refer" && (
              <p>{effects[entry.action]}</p>
            )}
          </AlertDescription>
        </Alert>
      ))}
    </div>
  )
}

type Choice = Decision["action"] | Reviewer
function practiceDecision(
  operator: StaffSession,
  decision: Decision | null | undefined,
  choice: Choice,
  reason: string
): Decision {
  if (!isUnderwriter(operator.role)) throw Error("Underwriter required.")
  const signature = {
    actorId: operator.id,
    actor: operator.name,
    role: operator.role,
    reason,
    at: new Date().toISOString(),
  }
  if (!decision && typeof choice === "string")
    return { ...signature, action: choice, events: [] }
  if (!decision || choice === "refer") throw Error("Invalid sample referral.")
  const id = String(decision.events.length + 1)
  const entry: ReferralEvent =
    typeof choice === "string"
      ? { ...signature, id, event: "referral_resolved", action: choice }
      : {
          ...signature,
          id,
          event: "referral_assigned",
          assigneeId: choice.id,
          assignee: choice.name,
          assigneeRole: choice.role,
        }
  return { ...decision, events: [...decision.events, entry] }
}

export function DecisionControls({
  file,
  operator,
  decision,
  onDecided,
}: {
  file: Submission
  operator: StaffSession
  decision?: Decision | null
  onDecided: (value: Decision) => void
}) {
  const [choice, setChoice] = useState<Choice>()
  const action = typeof choice === "object" ? "assign" : choice
  const [reason, setReason] = useState("")
  const [confirming, setConfirming] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState("")
  const remote = file.imported?.remote
  const { role, id, reviewers } = operator
  const last = decision?.events.at(-1)
  const assigned = last?.event === "referral_assigned" ? last : undefined
  const available = reviewers.filter(
    (r) => r.id !== decision?.actorId && r.id !== assigned?.assigneeId
  )
  const canAssign =
    decision && (role !== "underwriter" || id === decision.actorId)
  const canResolve = assigned?.assigneeId === id && id !== decision?.actorId
  const practiceSenior = !remote && role === "senior" && !decision
  const options =
    !decision || canResolve
      ? decisionOptions(
          role,
          { result: file.result, decision },
          file,
          remote ? undefined : demoDate,
          !!decision
        )
      : null
  const label =
    choice && typeof choice === "object"
      ? "Assign to " + choice.name
      : action
        ? actions[action]
        : ""
  function reset() {
    setChoice(undefined)
    setReason("")
    setConfirming(false)
    setError("")
  }
  async function save() {
    if (!choice || !reason.trim() || !confirming || busy) return
    setBusy(true)
    setError("")
    try {
      const text = reason.trim()
      if (!remote) onDecided(practiceDecision(operator, decision, choice, text))
      else if (!decision && typeof choice === "string")
        onDecided(await submitDecision(remote.reviewId, choice, text))
      else if (decision && choice !== "refer")
        onDecided(
          await submitReferral(
            remote.reviewId,
            assigned?.id ?? null,
            text,
            typeof choice === "string"
              ? { action: choice }
              : { assigneeId: choice.id }
          )
        )
      reset()
    } catch (e) {
      setError(
        e instanceof Error ? e.message : "Refresh the inbox before retrying."
      )
    } finally {
      setBusy(false)
    }
  }
  return (
    <>
      <p className="text-sm text-muted-foreground">
        {options?.message ??
          (assigned
            ? "Awaiting review by " + assigned.assignee + "."
            : !canAssign
              ? "Awaiting referral assignment."
              : available.length
                ? "Choose an independent senior or chief reviewer."
                : "No eligible senior or chief reviewer is active. This case remains unassigned.")}
        {practiceSenior &&
          !options?.blocked &&
          " To practice a referral, start in the Underwriter view."}
      </p>
      <div
        className="flex flex-wrap gap-2"
        role="group"
        aria-label="Underwriting actions"
      >
        {options && !options.blocked && (
          <>
            <Button
              className="flex-1"
              variant="outline"
              disabled={!options.canQuote}
              onClick={() => setChoice("quote")}
            >
              Quote
            </Button>
            <Button
              className="flex-1"
              variant="outline"
              disabled={options.referOnly}
              onClick={() => setChoice("decline")}
            >
              Decline
            </Button>
            {!decision && !practiceSenior && (
              <Button
                className="flex-1"
                variant="outline"
                onClick={() => setChoice("refer")}
              >
                Refer
              </Button>
            )}
          </>
        )}
        {canAssign && available.length > 0 && (
          <DropdownMenu>
            <DropdownMenuTrigger
              render={<Button variant="outline" className="flex-1" />}
            >
              {assigned ? "Reassign" : "Assign reviewer"}
              <ChevronDown data-icon="inline-end" />
            </DropdownMenuTrigger>
            <DropdownMenuContent className="max-h-64 overflow-y-auto">
              {available.map((r) => (
                <DropdownMenuItem key={r.id} onClick={() => setChoice(r)}>
                  {r.name} · {roleTitles[r.role]}
                </DropdownMenuItem>
              ))}
            </DropdownMenuContent>
          </DropdownMenu>
        )}
      </div>
      <Dialog
        open={!!action}
        onOpenChange={(open) => {
          if (!open && !busy) reset()
        }}
      >
        {action && (
          <DialogContent
            className="max-h-[90dvh] overflow-y-auto"
            showCloseButton={!busy}
          >
            <DialogHeader>
              <DialogTitle>
                {confirming
                  ? "Confirm"
                  : decision
                    ? "Referral"
                    : "Record decision"}{" "}
                · {label}
              </DialogTitle>
              <DialogDescription>
                {!remote && "Sample only · Changes last until refresh. "}
                {effects[action]}
              </DialogDescription>
            </DialogHeader>
            <section className="flex flex-col gap-1 text-sm wrap-anywhere">
              <h3 className="font-semibold">{file.name}</h3>
              <p>
                {file.imported?.reference || file.id} · Revision{" "}
                {remote?.revision ?? 1} · {file.result.guideVersion}
              </p>
              {file.result.propertyUSD !== null && (
                <p>Property value · {usd(file.result.propertyUSD)}</p>
              )}
              {file.glUSD !== null && (
                <p>Liability limit · {usd(file.glUSD)}</p>
              )}
              <p>Guide result · {file.result.finding.replaceAll("_", " ")}</p>
            </section>
            {confirming ? (
              <div className="flex flex-col gap-2 text-sm">
                <h3 className="font-semibold">
                  {action === "assign"
                    ? "Assignment reason"
                    : "Decision reason"}
                </h3>
                <p className="wrap-anywhere whitespace-pre-wrap">
                  {reason.trim()}
                </p>
                <p role="status">
                  {remote
                    ? "This permanently records your name, role, action and reason."
                    : "This practice action stays in this tab."}{" "}
                  {action === "refer" || action === "assign"
                    ? "The case will appear in Referrals."
                    : "The review will move to Decisions and become read-only."}
                </p>
              </div>
            ) : (
              <FieldGroup>
                <Field>
                  <FieldLabel htmlFor="decision-reason">
                    {action === "assign"
                      ? "Assignment reason"
                      : "Decision reason"}
                  </FieldLabel>
                  <Textarea
                    id="decision-reason"
                    value={reason}
                    onChange={(e) => setReason(e.target.value)}
                    required
                    maxLength={1600}
                    rows={4}
                    placeholder={
                      action === "assign"
                        ? "Explain why this reviewer is needed."
                        : "Explain your decision using the evidence and guide."
                    }
                  />
                  <FieldDescription>
                    Required · Up to 1,600 characters. Your reason is visible to
                    staff.
                  </FieldDescription>
                </Field>
              </FieldGroup>
            )}
            {error && (
              <Alert variant="destructive">
                <TriangleAlert />
                <AlertTitle>Check the decision</AlertTitle>
                <AlertDescription>{error}</AlertDescription>
              </Alert>
            )}
            <DialogFooter>
              <DialogClose
                render={<Button variant="outline" disabled={busy} />}
              >
                Cancel
              </DialogClose>
              {confirming ? (
                <>
                  <Button
                    variant="outline"
                    disabled={busy}
                    onClick={() => {
                      setConfirming(false)
                      setError("")
                    }}
                  >
                    Back
                  </Button>
                  <Button
                    key="confirm"
                    onClick={save}
                    disabled={busy}
                    aria-busy={busy}
                  >
                    {busy
                      ? "Recording…"
                      : action === "assign"
                        ? "Confirm assignment"
                        : action === "refer"
                          ? "Confirm referral"
                          : "Confirm " + actions[action].toLowerCase()}
                  </Button>
                </>
              ) : (
                <Button
                  key="review"
                  disabled={!reason.trim()}
                  onClick={() => setConfirming(true)}
                >
                  {action === "assign"
                    ? "Review assignment"
                    : "Review decision"}
                </Button>
              )}
            </DialogFooter>
          </DialogContent>
        )}
      </Dialog>
    </>
  )
}
