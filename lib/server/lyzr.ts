export const endpoint = "https://agent-prod.studio.lyzr.ai/v3/inference/chat/"
export class AgentError extends Error {
  code: string
  constructor(code: string) {
    super(code)
    this.code = code
  }
}
function check(test: unknown): asserts test {
  if (!test) throw new AgentError("invalid_output")
}
export type LyzrConfig = { key: string; id: string; model: string }
export async function infer(
  message: string,
  runId: string,
  config: LyzrConfig,
  send: typeof fetch = fetch
): Promise<unknown> {
  let response: Response
  try {
    response = await send(endpoint, {
      method: "POST",
      cache: "no-store",
      redirect: "error",
      signal: AbortSignal.timeout(45000),
      headers: { "content-type": "application/json", "x-api-key": config.key },
      body: JSON.stringify({
        agent_id: config.id,
        user_id: "tarnfield-" + runId + "@example.com",
        session_id: runId,
        message,
      }),
    })
  } catch {
    throw new AgentError("unavailable")
  }
  if (!response.ok)
    throw new AgentError(
      [401, 403].includes(response.status)
        ? "credentials"
        : response.status === 429
          ? "rate_limited"
          : "unavailable"
    )
  try {
    const raw = await response.text()
    check(raw.length < 128000)
    const body = JSON.parse(raw)
    const data =
      typeof body.response === "string"
        ? JSON.parse(body.response)
        : body.response
    return data
  } catch {
    throw new AgentError("invalid_output")
  }
}
