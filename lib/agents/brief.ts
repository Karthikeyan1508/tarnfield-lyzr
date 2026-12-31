import { z } from "zod"
import {
  version as documentVersion,
  type AgentState,
  type DocumentReport,
} from "./document.ts"
import type { evaluate } from "../../reference/appetite.ts"

export const briefVersion = "brief-v1-" + documentVersion
export const topics = [
  "request",
  "property",
  "liability",
  "loss",
  "construction",
  "revenue",
] as const
export const actions = {
  reconcile_property:
    "Obtain documented confirmation of the property total. Keep both figures until the discrepancy is resolved.",
  verify_candidates:
    "Check these readings against the originals before using them.",
  review_gaps:
    "Review the missing or uncertain evidence in the saved review and document read.",
} as const

export const briefSchema = z.strictObject({
  sections: z.array(
    z.strictObject({
      topic: z.enum(topics),
      sourceIds: z.array(z.string()),
    })
  ),
  propertyComparison: z.enum(["different", "equal", "unconfirmed"]),
  followUps: z.array(
    z.enum(["reconcile_property", "verify_candidates", "review_gaps"])
  ),
})
export type Plan = z.infer<typeof briefSchema>
export type Topic = Plan["sections"][number]["topic"]
export type Reading = DocumentReport["facts"][number]
export type ReviewResult = ReturnType<typeof evaluate>
export type BriefReport = {
  documentRunId: string
  finding: string
  guideVersion: string
  ruleIds: string[]
  sections: { topic: Topic; sentence: string; citations: Reading[] }[]
  followUps: {
    action: keyof typeof actions
    citations: Reading[]
    details: string[]
  }[]
}
export type BriefState = AgentState<BriefReport> & { ready: boolean }
