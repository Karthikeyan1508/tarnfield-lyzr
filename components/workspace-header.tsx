"use client"

import Image from "next/image"
import { BookOpen, Sun, Moon, ChevronDown } from "lucide-react"
import { useTheme } from "next-themes"
import { Avatar, AvatarFallback } from "@/components/ui/avatar"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog"
import { Separator } from "@/components/ui/separator"
import { views, homeView, viewStaff, type View } from "@/lib/workspace-views"
import type { StaffSession } from "@/lib/workspace-client"
import { roleTitles, isUnderwriter } from "@/lib/decisions"
import {
  DropdownMenu,
  DropdownMenuTrigger,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuItem,
} from "@/components/ui/dropdown-menu"
import { guide } from "@/reference/appetite"

function GuideDialog() {
  return (
    <Dialog>
      <DialogTrigger
        render={<Button variant="ghost" aria-label="Appetite guide" />}
      >
        <BookOpen data-icon="inline-start" />
        <span className="hidden sm:inline">Appetite guide</span>
      </DialogTrigger>
      <DialogContent className="max-h-[90dvh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>Appetite guide</DialogTitle>
          <DialogDescription>
            {guide.version} · Tarnfield confirmed the claims periods, property
            authority and mandatory referrals. The operation, state,
            construction and GL limits are demo assumptions.
          </DialogDescription>
        </DialogHeader>
        <dl className="flex flex-col divide-y text-sm">
          {Object.entries(guide.rules).map(([id, rule]) => (
            <div key={id} className="flex items-start gap-4 py-3">
              <dt className="font-mono text-muted-foreground">{id}</dt>
              <dd className="flex-1 leading-relaxed">{rule}</dd>
            </div>
          ))}
        </dl>
        <p className="text-sm text-muted-foreground">
          Only an underwriter can decide whether to quote, decline or refer a
          submission.
        </p>
      </DialogContent>
    </Dialog>
  )
}

export function WorkspaceHeader({
  staff,
  view,
  onView,
  onSwitchWorkspace,
  onExit,
}: {
  staff?: StaffSession
  view: View
  onView: (view: View) => void
  onSwitchWorkspace?: () => void
  onExit?: () => void
}) {
  const identity = staff ?? viewStaff(view)
  const roleTitle = isUnderwriter(identity.role)
    ? roleTitles[identity.role]
    : identity.role === "assistant"
      ? "Assistant"
      : "Compliance"
  const { resolvedTheme, setTheme } = useTheme()
  return (
    <header className="border-b bg-background">
      <div className="mx-auto flex h-17 max-w-7xl items-center justify-between gap-2 px-4 sm:px-8 lg:px-12">
        <div className="flex items-center gap-2">
          <Image src="/icon.svg" alt="" width={32} height={32} unoptimized />
          <span className="text-xl font-semibold tracking-tight">
            Tarnfield
          </span>
          <Separator
            orientation="vertical"
            className="mx-2 hidden md:block data-vertical:h-5"
          />
          <span className="hidden text-sm text-muted-foreground md:inline">
            Underwriting
          </span>
          <Badge variant="secondary" className="ml-1 hidden lg:inline-flex">
            {staff ? "Shared" : "Demo"}
          </Badge>
        </div>
        <div className="flex items-center gap-1 sm:gap-2">
          <GuideDialog />
          <Button
            variant="ghost"
            size="icon"
            aria-label="Toggle color theme"
            title="Toggle color theme (D)"
            onClick={() =>
              setTheme(resolvedTheme === "dark" ? "light" : "dark")
            }
          >
            <Moon className="dark:hidden" />
            <Sun className="hidden dark:block" />
          </Button>
          <Separator
            orientation="vertical"
            className="mx-2 data-vertical:h-6"
          />
          <DropdownMenu>
            <DropdownMenuTrigger
              render={
                <Button
                  variant="ghost"
                  aria-label={"Switch view · " + views[view]}
                />
              }
            >
              <Avatar size="sm">
                <AvatarFallback>
                  {identity.name
                    .split(" ")
                    .map((s) => s[0])
                    .join("")
                    .slice(0, 2)}
                </AvatarFallback>
              </Avatar>
              <span className="hidden sm:inline">{views[view]}</span>
              <ChevronDown data-icon="inline-end" />
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-64">
              <DropdownMenuGroup>
                <DropdownMenuLabel>
                  {identity.name} · {staff ? roleTitle : "Sample workspace"}
                </DropdownMenuLabel>
              </DropdownMenuGroup>
              <DropdownMenuSeparator />
              <DropdownMenuGroup>
                <DropdownMenuLabel>Switch view</DropdownMenuLabel>
                <DropdownMenuRadioGroup
                  value={view}
                  onValueChange={(value) => onView(value as View)}
                >
                  {(Object.keys(views) as View[]).map((id) => (
                    <DropdownMenuRadioItem key={id} value={id} closeOnClick>
                      {views[id]}
                      {staff &&
                        (staff.role === "compliance" ||
                          homeView(staff.role) !== id) && (
                          <span className="text-xs text-muted-foreground">
                            Read only
                          </span>
                        )}
                    </DropdownMenuRadioItem>
                  ))}
                </DropdownMenuRadioGroup>
              </DropdownMenuGroup>
              {onExit && (
                <>
                  <DropdownMenuSeparator />
                  {onSwitchWorkspace && (
                    <DropdownMenuItem onClick={onSwitchWorkspace}>
                      {staff
                        ? "Explore sample cases"
                        : "Return to shared inbox"}
                    </DropdownMenuItem>
                  )}
                  <DropdownMenuItem onClick={onExit}>
                    {onSwitchWorkspace ? "Sign out" : "Exit demo"}
                  </DropdownMenuItem>
                </>
              )}
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
      </div>
    </header>
  )
}
