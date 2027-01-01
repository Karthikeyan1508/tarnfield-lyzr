"use client"
import { useState, useEffect } from "react"
import {
  ChevronDown,
  RefreshCw,
  UserPlus,
  ShieldCheck,
  LogOut,
} from "lucide-react"
import { Button } from "@/components/ui/button"
import { Badge } from "@/components/ui/badge"
import { Input } from "@/components/ui/input"
import { Textarea } from "@/components/ui/textarea"
import {
  Field,
  FieldGroup,
  FieldLabel,
  FieldDescription,
} from "@/components/ui/field"
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from "@/components/ui/dialog"
import {
  DropdownMenu,
  DropdownMenuTrigger,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
} from "@/components/ui/dropdown-menu"
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs"
import { Alert, AlertTitle, AlertDescription } from "@/components/ui/alert"
import {
  staffRoles,
  changes,
  type Member,
  type Directory,
  type SessionInfo,
  type StaffRole,
} from "@/lib/access"
import {
  getDirectory,
  changeStaff,
  sessionDetails,
  type StaffSession,
  WorkspaceRequestError,
} from "@/lib/workspace-client"

function when(date: string) {
  return new Date(date).toLocaleString()
}
function message(e: unknown) {
  return e instanceof WorkspaceRequestError
    ? e.message
    : "Could not confirm the result. Refresh before trying again."
}
type Task = { action: keyof typeof changes; member?: Member }

export function AccessDialog({
  staff,
  admin,
  close,
}: {
  staff: StaffSession
  admin: boolean
  close: () => void
}) {
  const [info, setInfo] = useState<SessionInfo>()
  const [directory, setDirectory] = useState<Directory>()
  const [error, setError] = useState("")
  const [busy, setBusy] = useState(false)
  const [task, setTask] = useState<Task>()
  const [newKey, setNewKey] = useState("")
  const [notice, setNotice] = useState("")
  const [refresh, setRefresh] = useState(0)
  const [filter, setFilter] = useState("")
  const [role, setRole] = useState<StaffRole>("compliance")
  const [reason, setReason] = useState("")
  const [name, setName] = useState("")
  const [visible, setVisible] = useState(false)
  useEffect(() => {
    let active = true
    const load = admin
      ? getDirectory().then((data) => {
          if (active) setDirectory(data)
        })
      : sessionDetails().then((data) => {
          if (active) setInfo(data)
        })
    load.catch((err) => {
      if (active) setError(message(err))
    })
    return () => {
      active = false
    }
  }, [admin, refresh])
  function reload() {
    setDirectory(undefined)
    setInfo(undefined)
    setError("")
    setRefresh((v) => v + 1)
  }
  function choose(next?: Task) {
    setError("")
    setNotice("")
    setName("")
    setReason("")
    setRole(next?.member?.role ?? "compliance")
    setTask(next)
  }
  async function save() {
    if (!task || busy) return
    setBusy(true)
    setError("")
    const { action, member } = task
    try {
      const result = await changeStaff(
        member
          ? {
              action,
              id: member.id,
              version: member.version,
              reason,
              ...(action === "role" ? { role } : {}),
            }
          : { action, name, role, reason }
      )
      setTask(undefined)
      setNotice(result.key ? "" : changes[action] + " · Saved")
      setNewKey(result.key ?? "")
      setFilter("")
      reload()
    } catch (e) {
      setError(message(e))
    } finally {
      setBusy(false)
    }
  }
  async function endOthers() {
    setBusy(true)
    setError("")
    try {
      setInfo(await sessionDetails(true))
      setNotice("Other sessions signed out.")
    } catch (e) {
      setError(message(e))
    } finally {
      setBusy(false)
    }
  }
  const member = task?.member
  const members = directory?.members.filter((m) =>
    m.name.toLowerCase().includes(filter.trim().toLowerCase())
  )
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open && !busy) close()
      }}
    >
      <DialogContent
        className={
          admin && !task && !newKey
            ? "max-h-[90dvh] overflow-y-auto sm:max-w-2xl"
            : "max-h-[90dvh] overflow-y-auto"
        }
      >
        <DialogHeader>
          <DialogTitle>
            {newKey
              ? "Private staff key"
              : task
                ? changes[task.action]
                : admin
                  ? "Staff administration"
                  : "Account and sessions"}
          </DialogTitle>
          <DialogDescription className="wrap-anywhere">
            {newKey
              ? "Save this key in a password manager now. It is shown only once."
              : member
                ? member.name + " · " + staffRoles[member.role]
                : task
                  ? "New staff receive an individual key. Only database provisioning can grant administrator access."
                  : admin
                    ? "Manage inbox access and review account changes."
                    : staff.name +
                      " · " +
                      (staff.administrator
                        ? "Administrator"
                        : staffRoles[staff.role as StaffRole])}
          </DialogDescription>
        </DialogHeader>
        {error && (
          <Alert variant="attention">
            <AlertTitle>{error}</AlertTitle>
          </Alert>
        )}
        {notice && (
          <p role="status" className="text-sm">
            {notice}
          </p>
        )}
        {newKey ? (
          <>
            <Field>
              <FieldLabel htmlFor="issued-key">Key for {name}</FieldLabel>
              <Input
                id="issued-key"
                type={visible ? "text" : "password"}
                value={newKey}
                readOnly
                autoComplete="off"
                onFocus={(e) => e.target.select()}
              />
            </Field>
            <DialogFooter>
              <Button variant="outline" onClick={() => setVisible((v) => !v)}>
                {visible ? "Hide key" : "Show key"}
              </Button>
              <Button
                onClick={() => {
                  setNewKey("")
                  setVisible(false)
                  setName("")
                }}
              >
                Done
              </Button>
            </DialogFooter>
          </>
        ) : task ? (
          <form
            className="flex min-w-0 flex-col gap-6"
            onSubmit={(e) => {
              e.preventDefault()
              void save()
            }}
          >
            <FieldGroup>
              {!member && (
                <Field>
                  <FieldLabel htmlFor="new-name">Staff name</FieldLabel>
                  <Input
                    required
                    minLength={2}
                    maxLength={90}
                    id="new-name"
                    value={name}
                    disabled={busy}
                    onChange={(e) => setName(e.target.value)}
                  />
                </Field>
              )}
              {(!member || task.action === "role") && (
                <Field>
                  <FieldLabel htmlFor="new-role">Inbox role</FieldLabel>
                  <DropdownMenu>
                    <DropdownMenuTrigger
                      render={
                        <Button
                          type="button"
                          variant="outline"
                          id="new-role"
                          disabled={busy}
                          className="w-full justify-between"
                        />
                      }
                    >
                      {staffRoles[role]}
                      <ChevronDown data-icon="inline-end" />
                    </DropdownMenuTrigger>
                    <DropdownMenuContent align="start">
                      <DropdownMenuRadioGroup
                        value={role}
                        onValueChange={(v) => setRole(v as StaffRole)}
                      >
                        {Object.entries(staffRoles).map(([key, title]) => (
                          <DropdownMenuRadioItem
                            value={key}
                            key={key}
                            closeOnClick
                          >
                            {title}
                          </DropdownMenuRadioItem>
                        ))}
                      </DropdownMenuRadioGroup>
                    </DropdownMenuContent>
                  </DropdownMenu>
                </Field>
              )}
              {member && (
                <Alert>
                  <ShieldCheck />
                  <AlertTitle>
                    {task.action === "activate"
                      ? "The existing key will work again."
                      : "All current sessions will end."}
                  </AlertTitle>
                  <AlertDescription>
                    {task.action === "deactivate"
                      ? "Sign-in will be blocked. Review open assignments and pending referrals."
                      : task.action === "role"
                        ? "The next sign-in will use the new permissions. Review any outstanding assignments."
                        : "The staff key stays unchanged."}
                  </AlertDescription>
                </Alert>
              )}
              <Field>
                <FieldLabel htmlFor="staff-reason">
                  Reason for change
                </FieldLabel>
                <Textarea
                  id="staff-reason"
                  value={reason}
                  required
                  maxLength={500}
                  disabled={busy}
                  onChange={(e) => setReason(e.target.value)}
                />
                <FieldDescription>
                  Saved in access history. Omit private keys.
                </FieldDescription>
              </Field>
            </FieldGroup>
            <DialogFooter>
              <Button
                type="button"
                variant="outline"
                disabled={busy}
                onClick={() => {
                  choose()
                  reload()
                }}
              >
                Cancel
              </Button>
              <Button
                type="submit"
                variant={
                  task.action === "deactivate" ? "destructive" : "default"
                }
                disabled={
                  busy ||
                  !reason.trim() ||
                  (!member && name.trim().length < 2) ||
                  (task.action === "role" && role === member?.role)
                }
              >
                {busy ? "Saving…" : changes[task.action]}
              </Button>
            </DialogFooter>
          </form>
        ) : !admin && info ? (
          <>
            <dl className="flex flex-col gap-3 text-sm">
              {Object.entries({
                "Signed in": when(info.issued),
                Expires: when(info.expires),
                "Other active sessions": info.others,
              }).map(([label, value]) => (
                <div
                  key={label}
                  className="flex flex-wrap justify-between gap-2"
                >
                  <dt className="text-muted-foreground">{label}</dt>
                  <dd>{value}</dd>
                </div>
              ))}
            </dl>
            <DialogFooter>
              <Button variant="outline" onClick={reload} disabled={busy}>
                Refresh
              </Button>
              <Button disabled={busy || !info.others} onClick={endOthers}>
                <LogOut data-icon="inline-start" />
                Sign out other sessions
              </Button>
            </DialogFooter>
          </>
        ) : admin && directory ? (
          <Tabs defaultValue="people" className="min-w-0 gap-5">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <TabsList>
                <TabsTrigger value="people">Staff</TabsTrigger>
                <TabsTrigger value="log">Access history</TabsTrigger>
              </TabsList>
              <Button variant="ghost" size="sm" onClick={reload}>
                <RefreshCw data-icon="inline-start" />
                Refresh
              </Button>
            </div>
            <TabsContent value="people" className="min-w-0">
              <div className="flex flex-wrap gap-3">
                <Input
                  type="search"
                  className="min-w-36 flex-1"
                  aria-label="Search staff"
                  placeholder="Search staff"
                  value={filter}
                  onChange={(e) => setFilter(e.target.value)}
                />
                <Button onClick={() => choose({ action: "create" })}>
                  <UserPlus data-icon="inline-start" />
                  Add staff
                </Button>
              </div>
              <ul className="mt-3 divide-y">
                {members?.map((m) => (
                  <li
                    key={m.id}
                    className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-3 py-4"
                  >
                    <div className="flex min-w-0 flex-col gap-1.5 last:col-span-2">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="text-sm font-medium wrap-anywhere">
                          {m.name}
                        </span>
                        <Badge variant={m.active ? "ready" : "secondary"}>
                          {m.active ? "Active" : "Inactive"}
                        </Badge>
                      </div>
                      <span className="text-xs text-muted-foreground">
                        {m.administrator
                          ? "Administrator · Read-only inbox"
                          : staffRoles[m.role]}{" "}
                        · {m.sessions}{" "}
                        {m.sessions === 1 ? "session" : "sessions"}
                      </span>
                    </div>
                    {!m.administrator && m.id !== staff.id && (
                      <DropdownMenu>
                        <DropdownMenuTrigger
                          render={
                            <Button
                              variant="outline"
                              size="sm"
                              aria-label={"Manage " + m.name}
                            />
                          }
                        >
                          Manage
                          <ChevronDown data-icon="inline-end" />
                        </DropdownMenuTrigger>
                        <DropdownMenuContent align="end">
                          <DropdownMenuGroup>
                            {m.active && (
                              <DropdownMenuItem
                                onClick={() =>
                                  choose({ action: "role", member: m })
                                }
                              >
                                Change role
                              </DropdownMenuItem>
                            )}
                            {m.active && (
                              <DropdownMenuItem
                                disabled={!m.sessions}
                                onClick={() =>
                                  choose({ action: "revoke", member: m })
                                }
                              >
                                Sign out all sessions
                              </DropdownMenuItem>
                            )}
                            <DropdownMenuItem
                              onClick={() =>
                                choose({
                                  action: m.active ? "deactivate" : "activate",
                                  member: m,
                                })
                              }
                            >
                              {m.active
                                ? "Deactivate account"
                                : "Activate account"}
                            </DropdownMenuItem>
                          </DropdownMenuGroup>
                        </DropdownMenuContent>
                      </DropdownMenu>
                    )}
                  </li>
                ))}
              </ul>
              {!members?.length && (
                <p className="py-5 text-sm">No matching staff.</p>
              )}
            </TabsContent>
            <TabsContent value="log">
              <Alert className="mb-4">
                <AlertTitle>Security activity</AlertTitle>
                <AlertDescription className="flex flex-col gap-2">
                  <p>
                    {directory.security.scanning
                      ? "Upload scanning required · Local ClamAV"
                      : "Upload scanning off · Synthetic files only"}
                  </p>
                  <dl className="w-full divide-y">
                    {[
                      ["Failed sign-ins", directory.security.rejectedLogins],
                      ["Requests limited", directory.security.limited],
                      ["Scans passed", directory.security.cleanScans],
                      [
                        "Scans blocked or unavailable",
                        directory.security.scanBlocks,
                      ],
                    ].map(([title, count]) => (
                      <div
                        key={title}
                        className="flex items-baseline justify-between gap-4 py-1.5"
                      >
                        <dt>{title}</dt>
                        <dd className="text-sm font-semibold text-foreground tabular-nums">
                          {count}
                        </dd>
                      </div>
                    ))}
                  </dl>
                  <p>
                    Counts cover this server process since startup. Refresh to
                    update.
                  </p>
                </AlertDescription>
              </Alert>
              <p className="text-xs text-muted-foreground">
                Most recent 50 staff changes
              </p>
              <ol className="divide-y">
                {directory.history.map((entry) => (
                  <li
                    className="flex flex-col gap-1.5 py-4 text-sm wrap-anywhere"
                    key={entry.id}
                  >
                    <p className="font-medium">
                      {changes[entry.action]} · {entry.target}
                    </p>
                    <p className="text-xs text-muted-foreground">
                      {entry.actor} · {when(entry.at)}
                    </p>
                    {entry.before !== entry.after && (
                      <p>
                        {entry.before ? staffRoles[entry.before] + " → " : ""}
                        {staffRoles[entry.after]}
                      </p>
                    )}
                    <p>{entry.reason}</p>
                  </li>
                ))}
              </ol>
              {!directory.history.length && (
                <p className="py-4 text-sm">No staff changes recorded.</p>
              )}
            </TabsContent>
          </Tabs>
        ) : error ? (
          <Button variant="outline" onClick={reload}>
            Retry
          </Button>
        ) : (
          <p role="status">Loading access details…</p>
        )}
      </DialogContent>
    </Dialog>
  )
}
