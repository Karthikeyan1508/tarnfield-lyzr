"use client"

import { useEffect, useState } from "react"
import { Brand } from "@/components/brand"
import { ArrowRight, FlaskConical } from "lucide-react"
import {
  Card,
  CardHeader,
  CardTitle,
  CardDescription,
  CardContent,
  CardFooter,
} from "@/components/ui/card"
import { homeView, type View } from "@/lib/workspace-views"
import { Inbox } from "@/components/inbox"
import { WorkspaceHeader } from "@/components/workspace-header"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Field, FieldLabel, FieldGroup } from "@/components/ui/field"
import {
  openWorkspace,
  signOut,
  sessionDetails,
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
  useEffect(() => {
    if (!state?.staff) return
    function ended() {
      setPractice(false)
      setView(undefined)
      setState({})
      setError("Your session ended or the account changed. Sign in again.")
    }
    function check() {
      if (document.visibilityState === "visible")
        void sessionDetails().catch(() => {})
    }
    window.addEventListener("tarnfield-session-ended", ended)
    document.addEventListener("visibilitychange", check)
    return () => {
      window.removeEventListener("tarnfield-session-ended", ended)
      document.removeEventListener("visibilitychange", check)
    }
  }, [state?.staff])
  if (!state)
    return (
      <main
        className="flex min-h-dvh items-center justify-center gap-3 p-10 text-sm text-muted-foreground"
        role="status"
      >
        <Brand />
        Opening the inbox…
      </main>
    )
  if (!state.staff && !state.demo)
    return (
      <main className="grid min-h-dvh lg:grid-cols-[minmax(380px,44%)_1fr]">
        <section className="relative isolate flex flex-col justify-between gap-14 overflow-hidden bg-sidebar p-7 text-sidebar-foreground sm:p-12 lg:p-16">
          <Brand />
          <div className="relative z-10 flex flex-col items-start gap-5 lg:mb-28">
            <p className="text-xs font-medium tracking-[0.065em] text-muted-foreground uppercase">
              Commercial insurance
            </p>
            <p className="max-w-md font-display text-4xl leading-[1.1] tracking-[-0.05em] text-foreground sm:text-5xl lg:text-6xl">
              Underwriting workspace
            </p>
          </div>
          <div className="hidden lg:block" />
          <div
            className="landing-field pointer-events-none absolute inset-0 -z-10"
            aria-hidden
          />
        </section>
        <section className="flex items-center justify-center px-5 py-10 sm:p-10">
          <Card className="w-full max-w-md shadow-none ring-0 sm:[--card-spacing:--spacing(9)]">
            <CardHeader className="gap-2">
              <CardTitle>
                <h1 className="font-heading text-3xl leading-tight font-medium tracking-tight">
                  Sign in to the inbox
                </h1>
              </CardTitle>
              <CardDescription>
                Use your private staff key to access shared submissions and
                source files.
              </CardDescription>
            </CardHeader>
            <CardContent>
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
                    setError(
                      e instanceof Error ? e.message : "Could not sign in."
                    )
                  } finally {
                    setBusy(false)
                  }
                }}
              >
                <FieldGroup className="gap-5">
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
                  <Button type="submit" size="lg" disabled={busy}>
                    {busy ? "Signing in…" : "Open shared inbox"}
                    <ArrowRight data-icon="inline-end" />
                  </Button>
                </FieldGroup>
              </form>
            </CardContent>
            <CardFooter className="flex-col gap-3 border-t">
              <p className="text-sm text-muted-foreground">
                Try the workspace with synthetic data.
              </p>
              <Button
                className="w-full"
                type="button"
                variant="outline"
                onClick={() => {
                  setError("")
                  setState({ demo: true, records: [] })
                }}
              >
                <FlaskConical data-icon="inline-start" />
                Explore sample cases
              </Button>
            </CardFooter>
          </Card>
        </section>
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
      <main className="lg:ml-56">
        <div className="mx-auto max-w-[1440px] px-4 py-6 sm:px-8 sm:py-8 xl:px-12 xl:py-9">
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
        </div>
      </main>
    </>
  )
}
