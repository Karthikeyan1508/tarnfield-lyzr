// Only the server resolves agent IDs. No keys, Neon URLs or case data belong in the graph.
export const flowName = "Tarnfield · Synthetic submission review v1"
export const stages = ["document", "brief", "broker"] as const
export type Stage = (typeof stages)[number]
export const nodeNames = {
  document: "Document Intelligence",
  brief: "Underwriting Brief",
  broker: "Broker Correspondence",
}

// Lyzr executes these two checks in its JavaScript sandbox. Forward only
// the precomputed, allowlisted prompt when the previous result supports it.
const helpers = `
const output = typeof $json.output === "string" ? JSON.parse($json.output) : $json.output;
const check = ok => { if (!ok) throw new Error("Evidence check failed"); };
const exact = (obj,keys) => obj && Object.keys(obj).sort().join(",") === keys;
const same = (a,b) => Array.isArray(a) && JSON.stringify(a.slice().sort())===JSON.stringify(b.slice().sort());
`
const checkRead =
  helpers +
  `
const expected=$json.expected;
check(exact(output,"concerns,documents,facts"));
for(const group of ["documents","facts","concerns"]){
 const signature = item => JSON.stringify(Object.entries(item).sort(([a],[b])=>a.localeCompare(b)));
 check(same(output[group].map(signature),expected[group].map(signature)));
}
;[{brief:$json.brief,broker:$json.broker,comparison:$json.comparison,checks:$json.checks}];
`
const checkBrief =
  helpers +
  `
const input=JSON.parse($json.brief);
check(exact(output,"followUps,propertyComparison,sections"));
check(output.propertyComparison===$json.comparison && same(output.followUps,$json.checks));
const selected=output.sections.map(s=>s.topic);
check(new Set(selected).size===selected.length && input.topics.every(t=>!t.required||selected.includes(t.topic)));
if(input.propertyConflict && input.topics.some(t=>t.topic==="property"))check(selected[0]==="property");
for(const section of output.sections){
 const topic=input.topics.find(t=>t.topic===section.topic);
 check(topic && exact(section,"sourceIds,topic") && same(section.sourceIds,topic.sourceIds));
}
;[{broker:$json.broker}];
`

export function graph(ids: Record<Stage, string>) {
  const node = (
    id: string,
    name: string,
    type: string,
    x: number,
    y: number,
    parameters: object = {}
  ) => ({
    id,
    name,
    type: "lyzr-nodes-base." + type,
    typeVersion: 1,
    position: [x, y],
    parameters,
  })
  const agent = (kind: Stage, x: number, y: number) =>
    node(kind, nodeNames[kind], "lyzr.agent", x, y, {
      agent_id: ids[kind],
      prompt: "={{ $json." + kind + " }}",
      memoryScope: "none",
    })
  const to = (...names: string[]) => ({
    main: names.map((node) => [{ node, type: "main", index: 0 }]),
  })
  const { document, brief, broker } = nodeNames
  return {
    name: flowName,
    nodes: [
      node("start", "Start", "trigger", 0, 0),
      node("route", "First missing report", "switch", 220, 0, {
        rules: {
          rules: stages.slice(0, 2).map((stage) => ({
            conditions: {
              conditions: [
                {
                  leftValue: "start",
                  operation: "equals",
                  rightValue: "run-" + stage,
                },
              ],
            },
          })),
        },
      }),
      agent("document", 460, -180),
      node("read-check", "Verify citations", "code", 710, -180, {
        jsCode: checkRead,
      }),
      agent("brief", 960, 0),
      node("brief-check", "Verify brief", "code", 1210, 0, {
        jsCode: checkBrief,
      }),
      agent("broker", 1460, 180),
    ],
    connections: {
      Start: to("First missing report"),
      "First missing report": to(document, brief, broker),
      [document]: to("Verify citations"),
      "Verify citations": to(brief),
      [brief]: to("Verify brief"),
      "Verify brief": to(broker),
    },
  }
}
