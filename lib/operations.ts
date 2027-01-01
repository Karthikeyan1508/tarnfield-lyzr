export const caseFilters = {
  all: "All submissions",
  mine: "My cases",
  unassigned: "Unassigned cases",
  alerts: "Notifications",
  expiring: "Expiring loss reports",
  held: "Awaiting evidence",
  ready: "Ready for review",
  refer: "Pending referrals",
  quote: "Quote recorded",
  decline: "Declined",
  conflicts: "Property confirmation needed",
  expired: "Expired loss reports",
  referred: "Referral history",
} as const

export type CaseFilter = keyof typeof caseFilters
export const pageSize = 8

export type Operations = {
  observed: string
  total: number
  mine: number
  alerts: number
  unassigned: number
  expiring: number
  held: number
  ready: number
  refer: number
  quote: number
  decline: number
  conflicts: number
  expired: number
  referred: number
  turnaround: number | null
  days: { day: string; received: number; seconds: number | null }[]
  property: { region: string; amount: number; cases: number }[]
  reviewers: {
    name: string
    owned: number
    pending: number
    decisions: number
  }[]
  flows: {
    completed: number
    failed: number
    interrupted: number
    active: number
  }
  matches: number
  cases: {
    submission: string
    id: string
    name: string
    reference: string | null
    revision: number
    received: string
    stage: "held" | "ready" | "refer" | "quote" | "decline"
    expired: boolean
    conflict: boolean
    reason: string | null
    reviewer: string | null
    owner: string | null
    remaining: number | null
    inactive: boolean
    assigned: string | null
    personal: boolean
    authority: string | null
    exception: boolean
  }[]
}
