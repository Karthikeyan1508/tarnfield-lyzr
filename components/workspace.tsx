"use client"

import { useEffect, useState } from "react"
import { homeView, type View } from "@/lib/workspace-views"
import { Inbox } from "@/components/inbox"
import { WorkspaceHeader } from "@/components/workspace-header"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Field, FieldLabel, FieldGroup } from "@/components/ui/field"
import {
  openWorkspace,
  signOut,
  type WorkspaceState,
} from "@/lib/workspace-client"

export function Workspace({ preview }: { preview: boolean }) {
  const [state, setState] = useState<WorkspaceState | undefined>(
    preview ? { demo: true } : undefined
  )
  const [error, setError] = useState("")
  const [busy, setBusy] = useState(false)
  const [selectedView, setView] = useState<View>()
  const [practice, setPractice] = useState(false)
  const staff = practice ? undefined : state?.staff
  const view = selectedView ?? homeView(staff?.role)
  useEffect(() => {
    if (preview) return
    let active = true
    openWorkspace()
      .then((s) => {
        if (active) setState(s)
      })
      .catch((e) => {
        if (active) {
          setState({})
          if (!e.message.startsWith("Sign in")) setError(e.message)
        }
      })
    return () => {
      active = false
    }
  }, [preview])
  if (!state)
    return (
      <main className="p-10 text-sm text-muted-foreground" role="status">
        Opening the inbox…
      </main>
    )
  if (!state.staff && !state.demo)
    return (
      <main className="mx-auto flex min-h-dvh max-w-sm flex-col justify-center gap-7 px-6">
        <div className="flex flex-col gap-2">
          <p className="text-sm font-medium text-muted-foreground">
            Tarnfield · Underwriting
          </p>
          <h1 className="text-2xl font-semibold tracking-tight">
            Sign in to the inbox
          </h1>
          <p className="text-sm text-muted-foreground">
            Use your private staff key to access shared submissions and source
            files.
          </p>
        </div>
        <form
          onSubmit={async (e) => {
            e.preventDefault()
            const key = String(
              new FormData(e.currentTarget).get("key") ?? ""
            ).trim()
            setBusy(true)
            setError("")
            try {
              setState(await openWorkspace(key))
            } catch (e) {
              setError(e instanceof Error ? e.message : "Could not sign in.")
            } finally {
              setBusy(false)
            }
          }}
        >
          <FieldGroup>
            <Field>
              <FieldLabel htmlFor="key">Staff access key</FieldLabel>
              <Input
                type="password"
                autoComplete="current-password"
                name="key"
                id="key"
                required
                maxLength={64}
              />
            </Field>
            {error && (
              <p role="alert" className="text-sm text-destructive">
                {error}
              </p>
            )}
            <Button type="submit" disabled={busy}>
              {busy ? "Signing in…" : "Open shared inbox"}
            </Button>
            <Button
              type="button"
              variant="outline"
              onClick={() => {
                setError("")
                setState({ demo: true, records: [] })
              }}
            >
              Explore sample cases
            </Button>
          </FieldGroup>
        </form>
      </main>
    )
  return (
    <>
      <WorkspaceHeader
        view={view}
        onView={setView}
        staff={staff}
        onSwitchWorkspace={
          state.staff
            ? () => {
                if (practice) window.location.reload()
                else {
                  setError("")
                  setView(undefined)
                  setPractice(true)
                }
              }
            : undefined
        }
        onExit={
          state.staff
            ? async () => {
                try {
                  await signOut()
                  setPractice(false)
                  setView(undefined)
                  setState({})
                  setError("")
                } catch {
                  setError(
                    "Could not sign out. Retry before leaving this device."
                  )
                }
              }
            : !preview && state.demo && state.records
              ? () => {
                  setView(undefined)
                  setState({})
                }
              : undefined
        }
      />
      <main className="mx-auto max-w-7xl px-4 py-7 sm:px-8 sm:py-11 lg:px-12">
        {error && (
          <p role="alert" className="text-sm text-destructive">
            {error}
          </p>
        )}
        <Inbox
          key={staff?.id ?? "demo"}
          view={view}
          staff={staff}
          initial={practice ? [] : (state.records ?? [])}
        />
      </main>
    </>
  )
}
