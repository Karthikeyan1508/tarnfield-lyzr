import { isDeepStrictEqual } from "node:util"
import { setTimeout as delay } from "node:timers/promises"
import { z } from "zod"
import { AgentError } from "./lyzr.ts"
import { lyzrConfig } from "./document-agent.ts"
import { briefConfig } from "./brief-agent.ts"
import { brokerConfig } from "./broker-agent.ts"
import { graph, stages, nodeNames, type Stage } from "./superflow-graph.ts"
import type { prepareFlow } from "./superflow-plan.ts"

export type ExecutionRef = {
  executionId: string
  versionId: string
  versionNumber: number
}
export type FlowProgress = ExecutionRef & {
  phase: "running" | "validating"
}

export function flowConfig() {
  const id = process.env.LYZR_SUPERFLOW_ID?.trim()
  const document = lyzrConfig(),
    brief = briefConfig(),
    broker = brokerConfig()
  if (
    !id ||
    !/^[a-zA-Z0-9_-]+$/.test(id) ||
    !document ||
    !brief ||
    !broker ||
    [document, brief, broker].some((a) => a.model !== "gpt-6-sol")
  )
    return null
  return {
    id,
    key: document.key,
    agents: { document, brief, broker },
    graph: graph({ document: document.id, brief: brief.id, broker: broker.id }),
  }
}

const execution = z
  .strictObject({
    execution_id: z.string().regex(/^[a-zA-Z0-9_-]+$/),
    status: z.string(),
  })
  .passthrough()
const item = z.object({ output: z.unknown(), status: z.literal("completed") })
const result = z.object({
  status: z.string(),
  execution_id: z.string(),
  node_outputs: z.record(z.string(), z.unknown()).optional(),
})

// Studio saves canvas positions independently of executable settings.
function executable(value: unknown) {
  const flow = z
    .object({ nodes: z.array(z.record(z.string(), z.unknown())) })
    .passthrough()
    .parse(value)
  return {
    ...flow,
    nodes: flow.nodes.map((node) => {
      const copy = { ...node }
      delete copy.position
      return copy
    }),
  }
}
export async function executeFlow(
  config: NonNullable<ReturnType<typeof flowConfig>>,
  plan: ReturnType<typeof prepareFlow>,
  send: typeof fetch = fetch,
  progress?: (event: FlowProgress) => Promise<void>,
  resume?: ExecutionRef
) {
  const timeout = AbortSignal.timeout(150000)
  async function request(path: string, body?: object) {
    try {
      const response = await send(
        "https://inference.studio.lyzr.ai/api/" + path,
        {
          method: body ? "POST" : "GET",
          headers: {
            "x-api-key": config.key,
            "content-type": "application/json",
          },
          cache: "no-store",
          redirect: "error",
          signal: AbortSignal.any([timeout, AbortSignal.timeout(20000)]),
          body: body ? JSON.stringify(body) : undefined,
        }
      )
      if (!response.ok)
        throw new AgentError(
          [401, 403].includes(response.status)
            ? "credentials"
            : response.status === 429
              ? "rate_limited"
              : "unavailable"
        )
      const text = await response.text()
      if (text.length > 4000000) throw new AgentError("invalid_output")
      return JSON.parse(text) as unknown
    } catch (e) {
      if (e instanceof AgentError) throw e
      throw new AgentError("unavailable")
    }
  }
  // Lyzr can fall back to a draft when no deployment exists. Check the
  // immutable snapshot, not the editable Studio canvas, before sending data.
  const path = "workflows/" + config.id + "/versions"
  const deployment = z.object({
    live_version_id: z.string().regex(/^[a-zA-Z0-9_-]+$/),
  })
  const live = deployment.safeParse(await request(path))
  if (!live.success) throw new AgentError("graph_changed")
  const versionId = live.data.live_version_id
  const version = z
    .object({
      version_id: z.string(),
      number: z.number().int().positive(),
      flow_data: z.unknown(),
    })
    .parse(await request(path + "/" + versionId))
  if (
    version.version_id !== versionId ||
    !isDeepStrictEqual(executable(version.flow_data), executable(config.graph))
  )
    throw new AgentError("graph_changed")
  // A recovery may only read the original execution. Never fall back to
  // starting a new paid run, even if the saved deployment has changed.
  let id: string
  if (resume) {
    if (
      resume.versionId !== versionId ||
      resume.versionNumber !== version.number
    )
      throw new AgentError("graph_changed")
    id = execution.shape.execution_id.parse(resume.executionId)
  } else {
    try {
      id = execution.parse(
        await request("workflows/execute", {
          workflow_id: config.id,
          input: [plan.input],
          environment: "live",
        })
      ).execution_id
    } catch (e) {
      if (
        e instanceof AgentError &&
        ["credentials", "rate_limited"].includes(e.code)
      )
        throw e
      throw new AgentError("unconfirmed")
    }
  }
  const update = (phase: FlowProgress["phase"]) =>
    progress?.({
      executionId: id,
      versionId,
      versionNumber: version.number,
      phase,
    })
  await update("running")
  for (;;) {
    const response = await request("executions/" + id).catch(async (e) => {
      // Only retry a transient GET. The submission POST is never replayed.
      if (
        !(e instanceof AgentError) ||
        e.code !== "unavailable" ||
        timeout.aborted
      )
        throw e
      await delay(750, undefined, { signal: timeout })
      return request("executions/" + id)
    })
    const run = result.parse(response)
    if (run.execution_id !== id) throw new AgentError("invalid_output")
    if (["running", "pending", "queued"].includes(run.status)) {
      await delay(2000, undefined, { signal: timeout })
      continue
    }
    if (run.status !== "success" || !run.node_outputs)
      throw new AgentError("flow_failed")
    await update("validating")
    const nodes = run.node_outputs
    const first = z.object({ "0": z.tuple([z.unknown()]) }).parse(nodes.Start)
    if (!isDeepStrictEqual(first[0][0], plan.input))
      throw new AgentError("invalid_output")
    const outputs: Partial<Record<Stage, unknown>> = {}
    for (const stage of stages) {
      const node = nodes[nodeNames[stage]]
      if (stages.indexOf(stage) < stages.indexOf(plan.start)) {
        if (node) throw new AgentError("invalid_output")
        continue
      }
      const { output } = z.object({ "0": z.tuple([item]) }).parse(node)[0][0]
      outputs[stage] = typeof output === "string" ? JSON.parse(output) : output
    }
    // Reject a deployment change during execution, even if the report looks valid.
    const current = deployment.safeParse(await request(path))
    if (!current.success || current.data.live_version_id !== versionId)
      throw new AgentError("graph_changed")
    return {
      executionId: id,
      versionId,
      versionNumber: version.number,
      reports: plan.validate(outputs),
    }
  }
}
