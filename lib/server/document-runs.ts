import { version, type DocumentReport } from "../agents/document.ts"
import { agentMessage } from "./sources.ts"
import { lyzrConfig, verifyOutput } from "./document-agent.ts"
import { loadRun, reservationSQL, runOnce } from "./agent-runs.ts"
import type { Staff } from "./workspace.ts"

const reader = () => ({
  kind: "document" as const,
  version,
  config: lyzrConfig(),
})
export const reserveSQL = reservationSQL("document")
export const loadAgentState = (reviewId: string, staff: Staff) =>
  loadRun<DocumentReport>(reader(), reviewId, staff)
export const startRead = (reviewId: string, staff: Staff) =>
  runOnce<DocumentReport>(
    {
      ...reader(),
      prepare: (packet, docs) => ({
        message: agentMessage(docs),
        validate: (raw) => verifyOutput(raw, docs, packet),
      }),
    },
    reviewId,
    staff
  )
