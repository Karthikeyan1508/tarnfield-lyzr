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
} from "@/lib/decisions"
import { submitDecision } from "@/lib/workspace-client"
import { usd, type prepareImport } from "@/lib/submissions"

const actions = { quote: "Quote", decline: "Decline", refer: "Refer" }
const effects = {
  quote:
    "Records the choice to quote. No price is calculated or sent, and no coverage is bound.",
  decline: "Records a decline. No notice is sent to the broker.",
  refer:
    "Records a referral for further review. This does not assign or notify another reviewer.",
}

export function DecisionSummary({ decision }: { decision: Decision }) {
  return (
    <Alert>
      <ClipboardCheck />
      <AlertTitle>{decisionLabels[decision.action]}</AlertTitle>
      <AlertDescription>
        <p>
          {decision.actor} · {roleTitles[decision.role]} ·{" "}
          {new Date(decision.at).toLocaleString()}
        </p>
        <p className="wrap-anywhere whitespace-pre-wrap">{decision.reason}</p>
        <p>{effects[decision.action]}</p>
      </AlertDescription>
    </Alert>
  )
}

export function DecisionControls({
  file,
  role,
  onDecided,
}: {
  file: ReturnType<typeof prepareImport>
  role: string
  onDecided: (value: Decision) => void
}) {
  const [action, setAction] = useState<Decision["action"]>()
  const [reason, setReason] = useState("")
  const [confirming, setConfirming] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState("")
  const remote = file.imported.remote
  if (!remote) return null
  const options = decisionOptions(role, remote, file)
  if (!options) return null
  if (options.blocked)
    return <p className="text-sm text-muted-foreground">{options.message}</p>

  function reset() {
    setAction(undefined)
    setReason("")
    setConfirming(false)
    setError("")
  }
  async function save() {
    if (!remote || !action || !reason.trim() || !confirming || busy) return
    setBusy(true)
    setError("")
    try {
      const saved = await submitDecision(remote.reviewId, action, reason.trim())
      onDecided(saved)
    } catch (e) {
      setError(
        e instanceof Error
          ? e.message
          : "Refresh the inbox to check the decision before retrying."
      )
    } finally {
      setBusy(false)
    }
  }
  return (
    <>
      <p className="text-sm text-muted-foreground">{options.message}</p>
      <div
        className="grid grid-cols-3 gap-2"
        role="group"
        aria-label="Underwriting actions"
      >
        <Button
          variant="outline"
          disabled={!options.canQuote}
          onClick={() => setAction("quote")}
        >
          Quote
        </Button>
        <Button
          variant="outline"
          disabled={options.referOnly}
          onClick={() => setAction("decline")}
        >
          Decline
        </Button>
        <Button variant="outline" onClick={() => setAction("refer")}>
          Refer
        </Button>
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
                {confirming ? "Confirm decision" : "Record decision"} ·{" "}
                {actions[action]}
              </DialogTitle>
              <DialogDescription>{effects[action]}</DialogDescription>
            </DialogHeader>
            <section className="flex flex-col gap-1 text-sm wrap-anywhere">
              <h3 className="font-semibold">{file.name}</h3>
              <p>
                {file.reference || file.id} · Revision {remote.revision} ·{" "}
                {file.result.guideVersion}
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
                <h3 className="font-semibold">Decision reason</h3>
                <p className="wrap-anywhere whitespace-pre-wrap">
                  {reason.trim()}
                </p>
                <p role="status">
                  This permanently records your name, role, decision and reason.
                  The review will move to Decisions and become read-only.
                </p>
              </div>
            ) : (
              <FieldGroup>
                <Field>
                  <FieldLabel htmlFor="decision-reason">
                    Decision reason
                  </FieldLabel>
                  <Textarea
                    id="decision-reason"
                    value={reason}
                    onChange={(e) => setReason(e.target.value)}
                    required
                    maxLength={1600}
                    rows={4}
                    placeholder="Explain your decision using the evidence and guide."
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
                  Review decision
                </Button>
              )}
            </DialogFooter>
          </DialogContent>
        )}
      </Dialog>
    </>
  )
}
