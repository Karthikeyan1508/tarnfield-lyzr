"use client"

import Image from "next/image"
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
      <main className="grid min-h-dvh grid-rows-[auto_1fr] lg:grid-cols-[44%_1fr] lg:grid-rows-1">
        <section className="dark relative isolate flex flex-col gap-6 overflow-hidden bg-background px-6 py-6 text-foreground sm:px-10 lg:gap-14 lg:p-12 xl:p-16">
          <Image
            src="/warehouse.webp"
            alt=""
            fill
            unoptimized
            className="pointer-events-none -z-10 object-cover object-right max-lg:mask-l-from-30% max-lg:mask-l-to-65% lg:mask-t-from-30% lg:mask-t-to-65% lg:object-[85%_bottom]"
          />
          <Brand />
          <div className="flex flex-col gap-4">
            <p className="hidden text-sm font-medium text-muted-foreground lg:block">
              Commercial insurance
            </p>
            <p className="max-w-[13ch] font-display text-[1.65rem] leading-[1.08] font-semibold tracking-[-0.04em] text-balance sm:text-4xl lg:text-5xl xl:text-6xl">
              Underwriting workspace
            </p>
          </div>
        </section>
        <section className="flex items-start justify-center px-6 py-8 sm:items-center sm:p-10">
          <Card className="w-full max-w-md shadow-none ring-0 sm:[--card-spacing:--spacing(8)] max-sm:[&>*]:px-0">
            <CardHeader className="gap-2">
              <CardTitle>
                <h1 className="font-heading text-2xl leading-tight font-semibold tracking-tight sm:text-3xl">
                  Sign in to the inbox
                </h1>
              </CardTitle>
              <CardDescription>
                Use your staff access key to review shared submissions and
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
                  <Field data-invalid={!!error}>
                    <FieldLabel htmlFor="key">Staff access key</FieldLabel>
                    <Input
                      type="password"
                      autoComplete="current-password"
                      name="key"
                      id="key"
                      aria-invalid={!!error}
                      aria-describedby={error ? "sign-in-error" : undefined}
                      required
                      maxLength={64}
                    />
                  </Field>
                  {error && (
                    <p
                      id="sign-in-error"
                      role="alert"
                      className="text-sm text-destructive"
                    >
                      {error}
                    </p>
                  )}
                  <Button
                    type="submit"
                    variant="brand"
                    size="lg"
                    disabled={busy}
                  >
                    {busy ? "Signing in…" : "Open shared inbox"}
                    <ArrowRight data-icon="inline-end" />
                  </Button>
                </FieldGroup>
              </form>
            </CardContent>
            <CardFooter className="flex-col gap-3 border-t text-center">
              <p className="text-sm text-muted-foreground">
                Explore synthetic cases without changing the shared inbox.
              </p>
              <Button
                className="w-full"
                type="button"
                variant="outline"
                disabled={busy}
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
