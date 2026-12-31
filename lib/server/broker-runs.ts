import {
  brokerVersion,
  type BrokerReport,
  type BrokerState,
} from "../agents/broker.ts"
import { briefVersion, type BriefReport } from "../agents/brief.ts"
import { brokerConfig, prepareBroker } from "./broker-agent.ts"
import { loadRun, runOnce } from "./agent-runs.ts"
import { loadAgentState } from "./document-runs.ts"
import { IntakeFailure, type Staff } from "./workspace.ts"

const broker = () => ({
  kind: "broker" as const,
  version: brokerVersion,
  config: brokerConfig(),
})

async function prerequisites(reviewId: string, staff: Staff) {
  const [read, brief] = await Promise.all([
    loadAgentState(reviewId, staff),
    loadRun<BriefReport>(
      { kind: "brief", version: briefVersion, config: null },
      reviewId,
      staff
    ),
  ])
  if (
    read.last &&
    brief.last &&
    brief.last.report.documentRunId === read.last.runId
  )
    return { read: read.last, brief: brief.last }
}

export async function loadBrokerState(
  reviewId: string,
  staff: Staff
): Promise<BrokerState> {
  const [state, prior] = await Promise.all([
    loadRun<BrokerReport>(broker(), reviewId, staff),
    prerequisites(reviewId, staff),
  ])
  return { ...state, ready: !!prior }
}

export async function startBroker(
  reviewId: string,
  staff: Staff
): Promise<BrokerState> {
  if (staff.role !== "assistant")
    throw new IntakeFailure(
      "Only assistants can prepare broker correspondence."
    )
  const prior = await prerequisites(reviewId, staff)
  if (!prior)
    throw new IntakeFailure(
      "Complete the document read and brief for this review first."
    )
  const state = await runOnce<BrokerReport>(
    {
      ...broker(),
      prepare: (packet, docs, review) =>
        prepareBroker(prior.read, prior.brief, packet, docs, review),
    },
    reviewId,
    staff
  )
  return { ...state, ready: true }
}
