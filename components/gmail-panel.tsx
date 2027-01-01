"use client"
import { useEffect, useState } from "react"
import { Mail, RefreshCw } from "lucide-react"
import { Alert, AlertTitle, AlertDescription } from "@/components/ui/alert"
import { Button } from "@/components/ui/button"
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogFooter,
  DialogDescription,
} from "@/components/ui/dialog"
import { gmailAction } from "@/lib/workspace-client"
import type { GmailStatus } from "@/lib/mail"

type Props = {
  status?: GmailStatus
  admin: boolean
  assistant: boolean
  refresh: () => void
}
export function GmailPanel({ status, admin, assistant, refresh }: Props) {
  const [dialog, setDialog] = useState<"connect" | "disconnect">()
  const [busy, setBusy] = useState(false)
  const [note, setNote] = useState(() =>
    typeof window !== "undefined" && window.location.hash === "#gmail-cancelled"
      ? "Google consent cancelled. No mailbox changes."
      : ""
  )
  const [error, setError] = useState(() =>
    typeof window !== "undefined" && window.location.hash === "#gmail-failed"
      ? "Could not verify the Google account, permissions or administrator session. Try connecting again."
      : ""
  )
  const [page, setPage] = useState<string>()
  useEffect(() => {
    if (window.location.hash.startsWith("#gmail-"))
      history.replaceState(null, "", "/")
  }, [])
  const linked = status?.state === "connected"
  const ready = status && status.state !== "unconfigured"
  const title = !ready
    ? "Gmail setup required"
    : linked
      ? "Shared Gmail inbox"
      : "Connect the shared Gmail inbox"
  async function run(action: "connect" | "disconnect" | "sync", next?: string) {
    if (busy) return
    setBusy(true)
    setNote("")
    setError("")
    try {
      if (action === "connect") {
        const { url } = await gmailAction("start")
        window.location.assign(url)
        return
      }
      if (action === "disconnect") {
        const result = await gmailAction("disconnect")
        setNote(
          result.revoked
            ? "Gmail disconnected."
            : "Local access removed. Check third-party access in your Google account to finish revoking permission."
        )
        setPage(undefined)
      } else {
        const result = await gmailAction("sync", { page: next })
        setPage(result.next)
        setNote(
          result.received +
            " received · " +
            result.existing +
            " previously imported · " +
            result.skipped +
            " skipped." +
            (result.skipped
              ? " Check the sender, subject, message ID and attachments in Gmail."
              : "")
        )
      }
      refresh()
    } catch (e) {
      setError(
        e instanceof Error ? e.message : "Check Gmail and refresh Broker mail."
      )
    } finally {
      setBusy(false)
      setDialog(undefined)
    }
  }
  if (!status) return null
  return (
    <>
      <Alert>
        <Mail />
        <AlertTitle className="wrap-anywhere">
          {title}
          {ready ? " · " + status.account : ""}
        </AlertTitle>
        <AlertDescription className="flex flex-col items-start gap-3">
          <p>
            {linked
              ? "Sync imports inbox messages labelled Tarnfield from approved senders. " +
                (status.delivery
                  ? "Sending requires approval and confirmation."
                  : "Gmail sending is off.")
              : admin
                ? ready
                  ? "Sign in to Google with the dedicated test mailbox. Your team keeps its Tarnfield logins."
                  : "Configure the Google OAuth client, mailbox and encryption key on the server. You can still inspect synthetic email files."
                : "An administrator can connect a shared account. You can still review existing messages here."}
          </p>
          {linked && status.enabled && !status.delivery && admin && (
            <p>Reconnect to grant permission to send mail.</p>
          )}
          <div className="flex flex-wrap gap-2">
            {admin && (
              <Button
                size="sm"
                variant="outline"
                disabled={!ready || busy}
                onClick={() => setDialog("connect")}
              >
                {linked ? "Reconnect Gmail" : "Connect Gmail"}
              </Button>
            )}
            {admin && (linked || status.state === "changed") && (
              <Button
                size="sm"
                disabled={busy}
                variant="outline"
                onClick={() => setDialog("disconnect")}
              >
                Disconnect
              </Button>
            )}
            {linked && !status.senders && (
              <p>
                Sync and delivery are paused until an administrator adds an
                approved test address.
              </p>
            )}
            {assistant && linked && !!status.senders && (
              <>
                <Button size="sm" disabled={busy} onClick={() => run("sync")}>
                  <RefreshCw data-icon="inline-start" />
                  {busy ? "Syncing…" : "Sync Gmail"}
                </Button>
                {page && (
                  <Button
                    size="sm"
                    variant="outline"
                    disabled={busy}
                    onClick={() => run("sync", page)}
                  >
                    Sync older mail
                  </Button>
                )}
              </>
            )}
          </div>
          {note && <p role="status">{note}</p>}
          {error && <p role="alert">{error}</p>}
        </AlertDescription>
      </Alert>
      <Dialog
        open={!!dialog}
        onOpenChange={(v) => {
          if (!v && !busy) setDialog(undefined)
        }}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>
              {dialog === "disconnect"
                ? "Disconnect Gmail?"
                : "Authorize a shared test inbox"}
            </DialogTitle>
            <DialogDescription className="wrap-anywhere">
              {dialog === "disconnect"
                ? "Stop new syncs and sends and request revocation at Google. Imported records and delivery history remain."
                : "Use " +
                  status.account +
                  " only. Google will ask for read access to the entire mailbox" +
                  (status.enabled ? " and permission to send email" : "") +
                  ". Synced messages are shared with Tarnfield staff. Use synthetic data only. Connecting sends nothing."}
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button
              variant="outline"
              disabled={busy}
              onClick={() => setDialog(undefined)}
            >
              Cancel
            </Button>
            <Button disabled={busy} onClick={() => dialog && run(dialog)}>
              {dialog === "disconnect"
                ? "Disconnect Gmail"
                : "Continue to Google"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  )
}
