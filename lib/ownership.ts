import type { Decision } from "./decisions.ts"

export type Owner = {
  id: string
  name: string
  role: "underwriter" | "senior" | "cuo"
}
export type Assignment = {
  id: string
  revision: number
  at: string
  actor: string
  role: string
  ownerId: string | null
  owner: string | null
  ownerRole: Owner["role"] | null
  available: boolean
  reason: string
}

export function ownerLabel(last?: Assignment, decision?: Decision | null) {
  if (decision) return null
  if (!last?.owner) return "Unassigned"
  return last.available ? last.owner : last.owner + " (inactive)"
}

// A loss report remains valid through day 90, measured in Eastern calendar days.
export const warningDays = 7
export function reportNotice(remaining: number | null) {
  if (remaining === null || remaining > warningDays) return null
  if (remaining < 0) return "Loss report expired"
  if (!remaining) return "Loss report expires today"
  return (
    "Loss report expires in " + remaining + (remaining === 1 ? " day" : " days")
  )
}
