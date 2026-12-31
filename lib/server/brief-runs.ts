import {
  briefVersion,
  type BriefState,
  type BriefReport,
} from "../agents/brief.ts"
import { briefConfig, prepareBrief } from "./brief-agent.ts"
import { loadRun, runOnce } from "./agent-runs.ts"
import { loadAgentState } from "./document-runs.ts"
import { IntakeFailure, type Staff } from "./workspace.ts"

const writer = () => ({
  kind: "brief" as const,
  version: briefVersion,
  config: briefConfig(),
})

export async function loadBriefState(
  reviewId: string,
  staff: Staff
): Promise<BriefState> {
  const [state, read] = await Promise.all([
    loadRun<BriefReport>(writer(), reviewId, staff),
    loadAgentState(reviewId, staff),
  ])
  return { ...state, ready: !!read.last }
}

export async function startBrief(
  reviewId: string,
  staff: Staff
): Promise<BriefState> {
  if (staff.role !== "assistant")
    throw new IntakeFailure("Only assistants can prepare a brief.")
  const { last } = await loadAgentState(reviewId, staff)
  if (!last)
    throw new IntakeFailure("Complete the document read for this review first.")
  const state = await runOnce<BriefReport>(
    {
      ...writer(),
      prepare: (packet, docs, review) =>
        prepareBrief(last, packet, docs, review),
    },
    reviewId,
    staff
  )
  return { ...state, ready: true }
}
