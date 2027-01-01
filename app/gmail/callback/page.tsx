"use client"
import { useEffect, useRef } from "react"
import { gmailAction } from "@/lib/workspace-client"
import { Alert, AlertTitle, AlertDescription } from "@/components/ui/alert"

export default function GmailCallback() {
  const started = useRef(false)
  useEffect(() => {
    if (started.current) return
    started.current = true
    const query = new URLSearchParams(location.search)
    const code = query.get("code"),
      state = query.get("state")
    history.replaceState(null, "", location.pathname)
    if (!code || !state) {
      location.replace("/#gmail-cancelled")
      return
    }
    // Returning from accounts.google.com is a cross-site navigation. This
    // same-origin POST authenticates with the existing SameSite=Strict session.
    gmailAction("finish", { code, state })
      .then(() => location.replace("/#gmail-connected"))
      .catch(() => location.replace("/#gmail-failed"))
  }, [])
  return (
    <main className="mx-auto max-w-md p-6">
      <Alert role="status">
        <AlertTitle>Connecting Gmail</AlertTitle>
        <AlertDescription>
          Checking your mailbox and administrator session…
        </AlertDescription>
      </Alert>
    </main>
  )
}
