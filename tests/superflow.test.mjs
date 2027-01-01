import { test, after, mock } from "node:test"
import assert from "node:assert/strict"
import { randomUUID } from "node:crypto"
import { runInNewContext } from "node:vm"
import { db, seed, staff, demo } from "./helpers/inbox.mjs"
import { lossPDF } from "./helpers/loss-pdf.mjs"
import { brokerExample } from "../scripts/broker-example.mjs"
import { nodeNames, stages } from "../lib/server/superflow-graph.ts"
import { prepareFlow } from "../lib/server/superflow-plan.ts"
import { flowConfig, executeFlow } from "../lib/server/superflow.ts"

mock.timers.enable({ apis: ["Date"], now: Date.parse("2026-12-31T18:00:00Z") })
const { startFlow, flowStatus, processQueue, flowHistory } =
  await import("../lib/server/superflow-runs.ts")
const { loadAgentState } = await import("../lib/server/document-runs.ts")
const { loadBriefState } = await import("../lib/server/brief-runs.ts")
const { loadBrokerState } = await import("../lib/server/broker-runs.ts")
const { correctEvidence } = await import("../lib/server/follow-up.ts")
const [birch, cedar] = await seed(0)
after(() => db.close())
Object.assign(process.env, {
  LYZR_API_KEY: "fixture-key",
  LYZR_SUPERFLOW_ID: "wf_test",
})
for (const stage of stages) {
  process.env["LYZR_" + stage.toUpperCase() + "_AGENT_ID"] = "fixture-" + stage
  process.env["LYZR_" + stage.toUpperCase() + "_MODEL"] = "gpt-6-sol"
}
const config = flowConfig()
const example = await brokerExample(false)
const plan = prepareFlow(example.packet, example.docs, example.review)
const nodes = Object.fromEntries(config.graph.nodes.map((n) => [n.id, n]))
function answer(input) {
  const brief = JSON.parse(input.brief ?? '{"topics":[]}')
  const evidence = JSON.parse(input.broker).evidence
  const sections = brief.topics
    .filter((s) => s.required)
    .map(({ topic, sourceIds }) => ({ topic, sourceIds }))
  if (brief.propertyConflict)
    sections.sort(
      (a, b) => Number(b.topic === "property") - Number(a.topic === "property")
    )
  return {
    document: input.expected,
    brief: {
      sections,
      followUps: input.checks,
      propertyComparison: input.comparison,
    },
    broker: evidence.length
      ? {
          outcome: "draft",
          subject: "Property value confirmation",
          requests: evidence.map((e) => ({
            topic: e.topic,
            sourceIds: e.sourceIds,
            sentence: e.alternatives[0],
          })),
        }
      : { outcome: "no_draft", subject: "", requests: [] },
  }
}
function service({
  change = () => {},
  onStart = () => {},
  onPoll = () => {},
  graph = config.graph,
  execution = "exec_test",
} = {}) {
  let input
  return async (url, options) => {
    assert.equal(options.headers["x-api-key"], "fixture-key")
    const base = "https://inference.studio.lyzr.ai/api/"
    if (url === base + "workflows/wf_test/versions")
      return Response.json({ live_version_id: "v1" })
    if (url === base + "workflows/wf_test/versions/v1")
      return Response.json({ version_id: "v1", number: 1, flow_data: graph })
    if (url === base + "workflows/execute") {
      const body = JSON.parse(options.body)
      assert.equal(body.workflow_id, "wf_test")
      assert.equal(body.environment, "live")
      assert.doesNotMatch(
        options.body,
        /fixture-key|reviewId|staff|actorId|agent_id|object_key|claimant|@summit|\.pdf|\.xlsx|HOLD|SENIOR_REVIEW/
      )
      input = body.input[0]
      await onStart(input)
      return Response.json({ execution_id: "exec_test", status: "running" })
    }
    assert.equal(url, base + "executions/exec_test")
    await onPoll()
    const outputs = answer(structuredClone(input))
    change(outputs)
    const data = { Start: { 0: [input] } }
    for (const stage of stages.slice(stages.indexOf(input.start.slice(4)))) {
      data[nodeNames[stage]] = {
        0: [{ status: "completed", output: outputs[stage] }],
      }
    }
    return Response.json({
      execution_id: execution,
      status: "success",
      node_outputs: data,
    })
  }
}
test("the graph has three managed agents, no delivery tools and checked transitions", () => {
  assert.equal(config.graph.nodes.length, 7)
  for (const stage of stages) {
    assert.equal(nodes[stage].parameters.agent_id, "fixture-" + stage)
    assert.equal(nodes[stage].type, "lyzr-nodes-base.lyzr.agent")
  }
  assert.doesNotMatch(
    JSON.stringify(config.graph),
    /fixture-key|httpRequest|decision|approval/i
  )
  const input = plan.input,
    answerData = answer(input)
  const gate = (id, output) =>
    runInNewContext(
      nodes[id].parameters.jsCode,
      { $json: { ...input, output } },
      { timeout: 1000 }
    )[0]
  assert.equal(gate("read-check", answerData.document).brief, input.brief)
  assert.equal(gate("brief-check", answerData.brief).broker, input.broker)
  const wrong = structuredClone(answerData)
  wrong.document.facts[0].sourceId = "wrong"
  wrong.brief.sections[0].sourceIds = []
  assert.throws(() => gate("read-check", wrong.document), /Evidence/)
  assert.throws(() => gate("brief-check", wrong.brief), /Evidence/)
})
test("reject graph edits, unrelated execution results and changed citations", async () => {
  const edited = structuredClone(config.graph)
  edited.nodes[2].parameters.agent_id = "wrong"
  await assert.rejects(
    executeFlow(config, plan, service({ graph: edited })),
    /graph_changed/
  )
  await assert.rejects(
    executeFlow(config, plan, service({ execution: "other" })),
    /invalid_output/
  )
  await assert.rejects(
    executeFlow(
      config,
      plan,
      service({ change: (o) => (o.document.facts[0].sourceId = "wrong") })
    ),
    /invalid_output/
  )
  await assert.rejects(
    executeFlow(
      config,
      plan,
      service({ change: (o) => (o.brief.followUps = []) })
    ),
    /invalid_output/
  )
  await assert.rejects(
    executeFlow(
      config,
      plan,
      service({
        change: (o) => (o.broker.requests[0].sentence = "Send a quote."),
      })
    ),
    /invalid_output/
  )
  for (const [code, error] of [
    [401, "credentials"],
    [429, "rate_limited"],
    [500, "unavailable"],
  ])
    await assert.rejects(
      executeFlow(
        config,
        plan,
        async () => new Response(null, { status: code })
      ),
      new RegExp(error)
    )
})
test("only assistants can start the flow; failed validation saves no partial reports", async () => {
  for (const role of ["underwriter", "senior", "cuo", "compliance"])
    await assert.rejects(
      startFlow(birch.reviewId, { ...staff, role }, service()),
      /Only assistants/
    )
  await assert.rejects(
    startFlow(
      birch.reviewId,
      staff,
      service({ change: (o) => (o.broker.requests = []) })
    ),
    /source or format/
  )
  const state = await flowStatus(birch.reviewId, staff)
  assert.equal(state.failed, true)
  assert.equal(state.completed, 0)
  assert.equal(state.pending, false)
})
test("Birchway retry commits three linked reports once and serves the existing results on repeat", async () => {
  const id = birch.reviewId
  let calls = 0
  const send = service({
    onStart: async () => {
      calls++
      const duplicate = await startFlow(id, staff, service())
      assert.equal(duplicate.pending, true)
    },
  })
  assert.equal((await startFlow(id, staff, send)).completed, 3)
  assert.equal((await startFlow(id, staff, send)).completed, 3)
  assert.equal(calls, 1)
  const doc = (await loadAgentState(id, staff)).last
  const brief = (await loadBriefState(id, staff)).last
  const broker = (await loadBrokerState(id, staff)).last
  assert.equal(brief.report.documentRunId, doc.runId)
  assert.equal(broker.report.briefRunId, brief.runId)
  assert.match(broker.report.draft.body, /10,800,000/)
  const events = await db.query(
    "select detail from tarnfield.audit_events where review_id=$1 and event like '%_agent_completed' and detail->>'executionId'='exec_test'",
    [id]
  )
  assert.equal(events.rows.length, 3)
  assert.equal(new Set(events.rows.map((e) => e.detail.flowRunId)).size, 1)
})
test("Cedar reuses a prior read and has no broker draft or automated action", async () => {
  const { run } = await brokerExample(true)
  await db.query(
    "insert into tarnfield.audit_events(review_id,actor_id,event,detail) values ($1,$2,'document_agent_completed',$3)",
    [cedar.reviewId, staff.id, JSON.stringify({ ...run, runId: randomUUID() })]
  )
  const send = service({
    onStart: (input) => {
      assert.equal(input.start, "run-brief")
      assert.equal(input.document, undefined)
    },
  })
  assert.equal((await startFlow(cedar.reviewId, staff, send)).completed, 3)
  assert.equal(
    (await loadBrokerState(cedar.reviewId, staff)).last.report.draft,
    null
  )
  for (const table of ["broker_messages", "decisions"])
    assert.equal(
      (await db.query("select * from tarnfield." + table)).rows.length,
      0
    )
})
test("a new correction supersedes results still in flight", async () => {
  const data = new FormData()
  data.set("reviewId", birch.reviewId)
  data.set(
    "file",
    new File([await demo("replies/TF-1047/confirmation.txt")], "reply.txt")
  )
  data.set("reason", "Synthetic confirmation")
  async function save() {
    data.set("token", (await correctEvidence(data, staff, false)).token)
    return (await correctEvidence(data, staff, true)).remote.reviewId
  }
  const id = await save()
  let current
  const reissued = new File(
    [await demo("intake/loss-runs.pdf"), "\n% reissued"],
    "loss-runs.pdf"
  )
  data.set("reviewId", id)
  data.set("file", reissued)
  await assert.rejects(
    startFlow(
      id,
      staff,
      service({
        onStart: async () => {
          current = await save()
        },
      })
    ),
    /changed during/
  )
  assert.equal((await flowStatus(current, staff)).completed, 0)
  assert.equal((await loadAgentState(id, staff)).last, null)
})

test("no deployment or changed live version fails closed", async () => {
  const fake = service()
  const list = "https://inference.studio.lyzr.ai/api/workflows/wf_test/versions"
  for (const missing of [true, false]) {
    let starts = 0
    await assert.rejects(
      executeFlow(config, plan, async (url, opts) => {
        if (url === list && (missing || starts))
          return Response.json({ live_version_id: missing ? null : "changed" })
        if (url.endsWith("/execute")) starts++
        return fake(url, opts)
      }),
      /graph_changed/
    )
    assert.equal(starts, missing ? 0 : 1)
  }
})
test("only newly queued assistant work runs automatically and reload never resubmits it", async () => {
  process.env.TARNFIELD_SUPERFLOW_AUTO = "1"
  try {
    const { persist } = await import("../lib/server/workspace.ts")
    const docs = await Promise.all(
      ["application.pdf", "email.txt", "loss-runs.pdf", "schedule.xlsx"].map(
        async (n) => {
          const bytes = await demo("submissions/TF-1043/" + n)
          return new File(
            n === "email.txt" ? [bytes, "\nSynthetic flow test"] : [bytes],
            n
          )
        }
      )
    )
    const rec = await persist(docs, "", staff, true)
    const id = rec.remote.reviewId
    let activeReview = id
    let starts = 0
    const send = service({
      onStart: async () => {
        starts++
        assert.equal((await flowStatus(activeReview, staff)).pending, true)
      },
      onPoll: async () => {
        assert.equal((await flowStatus(activeReview, staff)).phase, "running")
      },
    })
    assert.equal((await flowStatus(id, staff)).queued, true)
    await processQueue({ ...staff, role: "underwriter" }, id, send)
    await processQueue({ ...staff, id: randomUUID() }, id, send)
    assert.equal(starts, 0)
    await Promise.all([
      processQueue(staff, id, send),
      processQueue(staff, undefined, send),
    ])
    await processQueue(staff, id, send)
    assert.equal(starts, 1)
    const status = await flowStatus(id, staff)
    assert.equal(status.completed, 3)
    assert.equal(status.pending, false)
    assert.equal(status.version, "1")
    const history = await flowHistory(id)
    assert.equal(
      history.filter((e) => e.event.endsWith("_completed")).length,
      3
    )
    assert.ok(history.every((e) => e.trigger === "automatic"))
    assert.deepEqual(
      history
        .filter((e) => e.event === "superflow_progress")
        .map((e) => e.phase),
      ["validating", "running"]
    )
    assert.equal(status.phase, null)
    assert.doesNotMatch(
      JSON.stringify(history),
      /fixture-key|agentId|@summit|inputDigest|report":/
    )
    const data = new FormData()
    data.set("reviewId", id)
    data.set("reason", "Synthetic reissue")
    data.set(
      "file",
      lossPDF(rec.packet, "18 Dec 2026", {
        period: "01 Dec 2021 to 30 Nov 2026",
        claims: 0,
      })
    )
    data.set("token", (await correctEvidence(data, staff, false, true)).token)
    assert.equal((await flowStatus(id, staff)).queued, false)
    const revised = await correctEvidence(data, staff, true, true)
    const next = revised.remote.reviewId
    assert.equal((await flowStatus(next, staff)).queued, true)
    await processQueue(
      staff,
      next,
      service({
        change: (o) => {
          o.broker.outcome = "invalid"
        },
      })
    )
    assert.equal((await flowStatus(next, staff)).failed, true)
    await processQueue(staff, next, send)
    assert.equal(starts, 1)
    activeReview = next
    await startFlow(next, staff, send)
    assert.equal(starts, 2)
    const trail = await flowHistory(next)
    assert.ok(trail.some((e) => e.revision === 1 && e.trigger === "automatic"))
    assert.ok(trail.some((e) => e.revision === 2 && e.trigger === "manual"))
    const facts = (await loadAgentState(next, staff)).last.report.facts
    const values = Object.fromEntries(facts.map((f) => [f.field, f.verbatim]))
    assert.equal(values.claims_count, "0")
    assert.equal(values.loss_issued, "18 Dec 2026")
    // The replacement PDF omits the total. Never inherit it from revision 1.
    assert.equal(values.total_incurred_usd, undefined)
    assert.equal((await loadBrokerState(next, staff)).last.report.draft, null)
  } finally {
    delete process.env.TARNFIELD_SUPERFLOW_AUTO
  }
})

async function reviewCopy(folder, label, queue = false) {
  const { persist } = await import("../lib/server/workspace.ts")
  const files = await Promise.all(
    ["application.pdf", "email.txt", "loss-runs.pdf", "schedule.xlsx"].map(
      async (name) => {
        const bytes = await demo(folder + "/" + name)
        return new File(
          name === "email.txt"
            ? [bytes, "\nSynthetic recovery test " + label]
            : [bytes],
          name
        )
      }
    )
  )
  return (await persist(files, "", staff, queue)).remote.reviewId
}

test("a transient execution read retries once without repeating the submission", async () => {
  const fake = service()
  let posts = 0,
    polls = 0
  const result = await executeFlow(config, plan, async (url, opts) => {
    if (opts.method === "POST") posts++
    if (url.includes("/executions/") && ++polls === 1)
      return new Response(null, { status: 503 })
    return fake(url, opts)
  })
  assert.equal(result.executionId, "exec_test")
  assert.equal(polls, 2)
  assert.equal(posts, 1)
})

test("a lost start acknowledgement never triggers an automatic second POST", async () => {
  const fake = service()
  let starts = 0
  await assert.rejects(
    executeFlow(config, plan, async (url, opts) => {
      if (opts.method === "POST") {
        starts++
        throw new Error("response lost")
      }
      return fake(url, opts)
    }),
    /unconfirmed/
  )
  assert.equal(starts, 1)
})

test("Birchway recovers an interrupted live result once without repeating the paid run", async () => {
  const id = await reviewCopy("intake", "Birchway")
  let starts = 0,
    disconnected = true,
    polls = 0
  const fake = service({ onStart: () => starts++ })
  const send = async (url, opts) => {
    if (url.includes("/executions/")) {
      polls++
      if (disconnected) return new Response(null, { status: 503 })
    }
    return fake(url, opts)
  }
  await assert.rejects(
    startFlow(id, staff, send, "recovery"),
    /execution changed/
  )
  await assert.rejects(startFlow(id, staff, send), /connection/)
  const status = await flowStatus(id, staff)
  assert.equal(status.recoverable, true)
  assert.equal(status.completed, 0)
  assert.equal(polls, 2)
  await assert.rejects(startFlow(id, staff, send), /execution changed/)
  await assert.rejects(
    startFlow(id, { ...staff, role: "underwriter" }, send, "recovery"),
    /Only assistants/
  )
  disconnected = false
  await Promise.all([
    startFlow(id, staff, send, "recovery"),
    startFlow(id, staff, send, "recovery"),
  ])
  assert.equal(starts, 1)
  assert.equal(polls, 3)
  assert.equal((await flowStatus(id, staff)).completed, 3)
  const events = await flowHistory(id)
  const saved = events.filter((x) => x.event.endsWith("_completed"))
  assert.equal(saved.length, 3)
  assert.ok(
    saved.every((x) => x.trigger === "recovery" && x.execution === "exec_test")
  )
  assert.match(
    (await loadBrokerState(id, staff)).last.report.draft.body,
    /10,800,000/
  )
})

test("Cedar can retrieve a stale reservation after a restart only from its original deployment", async () => {
  const id = await reviewCopy("submissions/TF-1043", "Cedar")
  const { readReview } = await import("../lib/server/agent-runs.ts")
  const { versions } = await import("../lib/server/superflow-plan.ts")
  const { packet, docs, review } = await readReview(id)
  const old = prepareFlow(packet, docs, review)
  const fake = service()
  await fake("https://inference.studio.lyzr.ai/api/workflows/execute", {
    headers: { "x-api-key": "fixture-key" },
    body: JSON.stringify({
      workflow_id: "wf_test",
      environment: "live",
      input: [old.input],
    }),
  })
  const meta = {
    actor: staff.name,
    version: versions.document,
    runId: old.ids.document,
    flowRunId: old.ids.document,
    trigger: "automatic",
    stage: "document",
  }
  await db.query(
    `insert into tarnfield.audit_events(review_id,actor_id,event,detail,occurred_at)
    values ($1,$2,'document_agent_started',$3,now()-interval '7 minutes'),
    ($1,$2,'superflow_progress',$4,now()-interval '6 minutes')`,
    [
      id,
      staff.id,
      JSON.stringify(meta),
      JSON.stringify({
        ...meta,
        executionId: "exec_test",
        versionId: "v1",
        versionNumber: 1,
        phase: "running",
      }),
    ]
  )
  assert.equal((await flowStatus(id, staff)).recoverable, true)
  let posts = 0,
    changed = true
  const send = async (url, opts) => {
    if (opts.method === "POST") posts++
    if (changed && url.endsWith("/versions"))
      return Response.json({ live_version_id: "v2" })
    if (changed && url.endsWith("/v2"))
      return Response.json({
        version_id: "v2",
        number: 2,
        flow_data: config.graph,
      })
    return fake(url, opts)
  }
  await assert.rejects(startFlow(id, staff, send, "recovery"), /Deploy/)
  assert.equal((await flowStatus(id, staff)).completed, 0)
  changed = false
  await startFlow(id, staff, send, "recovery")
  assert.equal(posts, 0)
  assert.equal((await flowStatus(id, staff)).completed, 3)
  assert.equal((await loadBrokerState(id, staff)).last.report.draft, null)
})

const { workerBatch } = await import("../lib/server/workflow-worker.ts")
const { workflowMonitor } = await import("../lib/server/workflow-monitor.ts")
test("the persistent queue drains both cases across worker restarts and competing sessions", async (t) => {
  // Set the disposable database's intake timestamps before the append-only
  // rows are created. New reservations must use the current database clock.
  const setClock = (value) =>
    db.exec(
      "alter table tarnfield.audit_events alter column occurred_at set default " +
        value
    )
  await setClock("now() - interval '20 minutes'")
  let ids
  try {
    ids = await Promise.all([
      reviewCopy("intake", "worker Birchway", true),
      reviewCopy("submissions/TF-1043", "worker Cedar", true),
    ])
  } finally {
    await setClock("now()")
  }
  const inboxIds = (
    await db.query(
      "select s.number from tarnfield.reviews r join tarnfield.submissions s on s.id=r.submission_id where r.id in ($1,$2)",
      ids
    )
  ).rows.map((r) => "IN-" + r.number)
  const monitor = async () =>
    (await workflowMonitor()).runs.filter((row) =>
      inboxIds.includes(row.inboxId)
    )
  assert.equal(await workerBatch(), 0)
  process.env.TARNFIELD_SUPERFLOW_AUTO = "1"
  t.after(() => {
    delete process.env.TARNFIELD_SUPERFLOW_AUTO
  })
  assert.deepEqual(
    (await monitor()).map((r) => r.status),
    ["queued", "queued"]
  )
  for (const id of ids) {
    const delayed = await flowStatus(id, staff)
    assert.equal(delayed.queued, true)
    assert.equal(delayed.pending, true)
    assert.equal(delayed.failed, false)
    assert.match(delayed.message, /Still queued/)
  }
  assert.ok(
    (await monitor()).every((r) => r.status === "queued" && r.seconds >= 1200)
  )
  await db.query("update tarnfield.staff set active=false where id=$1", [
    staff.id,
  ])
  try {
    assert.equal(await workerBatch(), 0)
    assert.ok((await monitor()).every((r) => r.status === "interrupted"))
    const blocked = await flowStatus(ids[0], { ...staff, id: randomUUID() })
    assert.equal(blocked.queued, false)
    assert.match(blocked.message, /no longer eligible/)
  } finally {
    await db.query("update tarnfield.staff set active=true where id=$1", [
      staff.id,
    ])
  }
  const providers = new Map()
  let observed = false
  async function send(url, opts) {
    if (opts.method === "POST") {
      const key = "execution_" + providers.size
      const provider = service()
      providers.set(key, provider)
      await provider(url, opts)
      observed ||= (await monitor()).some((x) => x.status === "running")
      return Response.json({ execution_id: key, status: "running" })
    }
    if (url.includes("/executions/")) {
      const key = url.split("/").at(-1)
      const response = await providers.get(key)(
        url.replace(key, "exec_test"),
        opts
      )
      return Response.json({ ...(await response.json()), execution_id: key })
    }
    return service()(url, opts)
  }
  await Promise.all([
    workerBatch(send),
    workerBatch(send),
    processQueue(staff, ids[0], send),
  ])
  assert.equal(observed, true)
  assert.equal(providers.size, 2)
  assert.equal(await workerBatch(send), 0)
  const runs = await monitor()
  assert.equal(runs.length, 2)
  assert.ok(
    runs.every(
      (r) =>
        r.status === "completed" && r.seconds >= 0 && r.trigger === "automatic"
    )
  )
  assert.doesNotMatch(
    JSON.stringify(runs),
    /agentId|executionId|object_key|@summit|inputDigest|report"|fixture-key|access_hash/
  )
  assert.ok((await loadBrokerState(ids[0], staff)).last.report.draft)
  assert.equal((await loadBrokerState(ids[1], staff)).last.report.draft, null)
})
test("a restarted worker retrieves acknowledged work once and leaves uncertain starts alone", async (t) => {
  process.env.TARNFIELD_SUPERFLOW_AUTO = "1"
  t.after(() => {
    delete process.env.TARNFIELD_SUPERFLOW_AUTO
  })
  const { versions } = await import("../lib/server/superflow-plan.ts")
  const { readReview } = await import("../lib/server/agent-runs.ts")
  const id = await reviewCopy("submissions/TF-1043", "interrupted Cedar", true)
  const unknown = await reviewCopy("intake", "lost acknowledgement", true)
  const { packet, docs, review } = await readReview(id)
  const plan = prepareFlow(packet, docs, review)
  const fake = service()
  await fake("https://inference.studio.lyzr.ai/api/workflows/execute", {
    headers: { "x-api-key": "fixture-key" },
    body: JSON.stringify({
      workflow_id: "wf_test",
      environment: "live",
      input: [plan.input],
    }),
  })
  const base = {
    trigger: "automatic",
    actor: staff.name,
    stage: "document",
    version: versions.document,
  }
  const known = {
    ...base,
    runId: plan.ids.document,
    flowRunId: plan.ids.document,
  }
  const missing = { ...base, runId: randomUUID(), flowRunId: randomUUID() }
  await db.query(
    `insert into tarnfield.audit_events(review_id,actor_id,event,detail,occurred_at)
  values ($1,$2,'document_agent_started',$3,now()-interval '8 minutes'),
  ($1,$2,'superflow_progress',$4,now()-interval '7 minutes'),
  ($5,$2,'document_agent_started',$6,now()-interval '8 minutes')`,
    [
      id,
      staff.id,
      JSON.stringify(known),
      JSON.stringify({
        ...known,
        executionId: "exec_test",
        versionId: "v1",
        versionNumber: 1,
      }),
      unknown,
      JSON.stringify(missing),
    ]
  )
  let posts = 0
  const send = (url, opts) => {
    if (opts.method === "POST") posts++
    return fake(url, opts)
  }
  assert.equal(await workerBatch(send), 1)
  assert.equal(await workerBatch(send), 0)
  assert.equal(posts, 0)
  assert.equal((await flowStatus(id, staff)).completed, 3)
  assert.equal((await flowStatus(unknown, staff)).completed, 0)
  const { runs } = await workflowMonitor()
  assert.ok(runs.some((x) => x.status === "interrupted" && x.seconds === null))
  assert.ok(runs.some((x) => x.status === "failed" && x.note))
  assert.ok(
    runs.some((x) => x.status === "completed" && x.trigger === "recovery")
  )
})
