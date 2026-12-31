import { z } from "zod"
import { briefVersion, type Reading } from "./brief.ts"
import type { AgentState } from "./document.ts"

export const brokerVersion = "broker-v1-" + briefVersion

export const brokerSchema = z.strictObject({
  outcome: z.enum(["draft", "no_draft"]),
  subject: z.enum([
    "Property value confirmation",
    "Loss history request",
    "Submission follow-up",
    "",
  ]),
  requests: z.array(
    z.strictObject({
      topic: z.enum(["property", "loss_history"]),
      sentence: z.string(),
      sourceIds: z.array(z.string()),
    })
  ),
})
export type BrokerPlan = z.infer<typeof brokerSchema>
export type BrokerReport = {
  briefRunId: string
  documentRunId: string
  citations: Reading[]
  internalChecks: boolean
  draft: {
    subject: string
    body: string
    topics: BrokerPlan["requests"][number]["topic"][]
  } | null
}
export type BrokerState = AgentState<BrokerReport> & { ready: boolean }
