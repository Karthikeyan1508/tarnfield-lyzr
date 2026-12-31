"use client"

import { Brand } from "@/components/brand"
import {
  BookOpen,
  PanelsTopLeft,
  Sun,
  Moon,
  ChevronDown,
  FlaskConical,
  Inbox,
  LogOut,
} from "lucide-react"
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
      <DialogContent className="sm:max-w-2xl">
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
              <dt>
                <Badge variant="outline">{id}</Badge>
              </dt>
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
    <header className="border-b bg-card lg:ml-56">
      <div className="mx-auto flex h-15 max-w-[1440px] items-center justify-between gap-1 px-4 sm:px-8 xl:px-12">
        <div className="flex items-center gap-3 lg:hidden">
          <Brand />
        </div>
        <div className="hidden items-center gap-3 text-sm lg:flex">
          <PanelsTopLeft className="size-4 text-muted-foreground" />
          <span className="font-medium">Underwriting</span>
          <Separator
            orientation="vertical"
            className="mx-1 data-vertical:h-4"
          />
          <span className="text-muted-foreground">
            {staff ? "Shared workspace" : "Sample workspace"}
          </span>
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
            className="mx-1 hidden sm:mx-2 sm:block data-vertical:h-6"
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
            <DropdownMenuContent
              align="end"
              sideOffset={10}
              className="w-72 max-w-[calc(100vw-2rem)]"
            >
              <DropdownMenuGroup>
                <DropdownMenuLabel>
                  <span className="block text-sm font-semibold wrap-anywhere text-foreground">
                    {identity.name}
                  </span>
                  <span className="mt-0.5 block">
                    {staff ? roleTitle : "Sample workspace"}
                  </span>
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
                          <Badge variant="secondary" className="ml-auto">
                            Read only
                          </Badge>
                        )}
                    </DropdownMenuRadioItem>
                  ))}
                </DropdownMenuRadioGroup>
              </DropdownMenuGroup>
              {onExit && (
                <>
                  <DropdownMenuSeparator />
                  <DropdownMenuGroup>
                    {onSwitchWorkspace && (
                      <DropdownMenuItem onClick={onSwitchWorkspace}>
                        {staff ? <FlaskConical /> : <Inbox />}
                        {staff
                          ? "Explore sample cases"
                          : "Return to shared inbox"}
                      </DropdownMenuItem>
                    )}
                    <DropdownMenuItem onClick={onExit}>
                      <LogOut />
                      {onSwitchWorkspace ? "Sign out" : "Exit demo"}
                    </DropdownMenuItem>
                  </DropdownMenuGroup>
                </>
              )}
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
      </div>
    </header>
  )
}
