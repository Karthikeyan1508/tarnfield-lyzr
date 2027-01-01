export const staffRoles = {
  assistant: "Assistant",
  underwriter: "Underwriter",
  senior: "Senior underwriter",
  cuo: "Chief underwriting officer",
  compliance: "Compliance · Read only",
}
export type StaffRole = keyof typeof staffRoles
export const changes = {
  create: "Create account",
  activate: "Activate account",
  deactivate: "Deactivate account",
  role: "Change role",
  revoke: "Sign out all sessions",
}
export type Member = {
  id: string
  name: string
  role: StaffRole
  active: boolean
  administrator: boolean
  sessions: number
  version: string
}
export type Directory = {
  security: {
    scanning: boolean
    rejectedLogins: number
    limited: number
    cleanScans: number
    scanBlocks: number
  }
  members: Member[]
  history: {
    id: string
    actor: string
    target: string
    action: keyof typeof changes
    before: StaffRole | null
    after: StaffRole
    reason: string
    at: string
  }[]
}
export type SessionInfo = { issued: string; expires: string; others: number }
