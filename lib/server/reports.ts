import { easternDay } from "../../reference/appetite.ts"
import { z } from "zod"
import { operations } from "./operations.ts"
import { database, inboxQuery, IntakeFailure } from "./workspace.ts"
import type { Packet, Revision } from "../intake/model.ts"
import type { Assignment } from "../ownership.ts"
import {
  decisionLabels,
  outcome,
  reviewerName,
  type Decision,
} from "../decisions.ts"
import type { CaseReport, Line } from "../report.ts"
import type { BriefReport } from "../agents/brief.ts"
import { actions } from "../agents/brief.ts"
import { caseFilters } from "../operations.ts"

const limit = 5000
// Quote every cell, doubling embedded quotes. Keep spreadsheet formula
// prefixes inert even after leading whitespace or control characters.
export function csv(rows: unknown[][]) {
  if (rows.length > limit + 1)
    throw new IntakeFailure(
      "Export exceeds 5,000 rows. Choose a smaller case group."
    )
  function cell(value: unknown) {
    let text = String(value ?? "")
    if (
      /^[\s\p{Cc}\p{Cf}]*[=+@\-＝＋＠－]/u.test(text) ||
      /^[\t\r\n]/.test(text)
    )
      text = "'" + text
    return '"' + text.replaceAll('"', '""') + '"'
  }
  return (
    "\uFEFF" + rows.map((row) => row.map(cell).join(",")).join("\r\n") + "\r\n"
  )
}

export async function submissionCSV(filter: string, staffId: string) {
  const data = await operations(filter, 0, staffId, limit + 1)
  return csv([
    [
      "Case",
      "Applicant",
      "Reference",
      "Revision",
      "Received UTC",
      "Status",
      "Owner or reviewer",
      "Loss report expired",
      "Property conflict",
      "Snapshot UTC",
    ],
    ...data.cases.map((row) => [
      row.id,
      row.name,
      row.reference,
      row.revision,
      row.received,
      caseFilters[row.stage],
      row.inactive ? "Inactive" : (row.owner ?? row.reviewer),
      row.expired,
      row.conflict,
      data.observed,
    ]),
  ])
}

export async function decisionCSV() {
  const rows = await database().query(
    `select s.number,s.applicant,s.reference,
 coalesce(e.detail->>'revision',r.revision::text) as revision,
 e.event,e.occurred_at,st.name,coalesce(e.detail->>'role',e.detail->>'actor_role') as role,
 e.detail->>'action' as action,e.detail->>'assignee' as assignee,e.detail->>'reason' as reason
 from tarnfield.audit_events e join tarnfield.reviews r on r.id=e.review_id
 join tarnfield.submissions s on s.id=r.submission_id join tarnfield.staff st on st.id=e.actor_id
 where e.event in ('decision','referral_assigned','referral_resolved')
 order by e.id limit $1`,
    [limit + 1]
  )
  return csv([
    [
      "Case",
      "Applicant",
      "Reference",
      "Evidence revision",
      "Event",
      "Recorded UTC",
      "Actor",
      "Role",
      "Decision",
      "Referral reviewer",
      "Reason",
    ],
    ...rows.map((r) => [
      "IN-" + r.number,
      r.applicant,
      r.reference,
      r.revision,
      r.event,
      new Date(r.occurred_at).toISOString(),
      r.name,
      r.role,
      r.action,
      r.assignee,
      r.reason,
    ]),
  ])
}

function date(at: string) {
  return new Date(at).toISOString().replace("T", " ").slice(0, 19) + " UTC"
}
function money(amount: number | null) {
  return amount == null
    ? "Unavailable"
    : amount.toLocaleString("en-US", {
        style: "currency",
        currency: "USD",
        maximumFractionDigits: 2,
      })
}
function item(label: string, value: string, note?: string): Line {
  return { label, value, note }
}

// Use the same latest-revision guard as the inbox. One statement snapshots
// the evidence, decisions, approvals, handoffs and agent activity together.
export async function caseReport(reviewId: string): Promise<CaseReport> {
  if (!z.uuid().safeParse(reviewId).success)
    throw new IntakeFailure("Invalid review reference.")
  const [row] = await database().query(
    `select q.*,now() as generated,
 (select json_agg(json_build_object(
 'revision',v.revision,'event',e.event,'at',e.occurred_at,'actor',st.name,
 'model',e.detail->>'model','phase',e.detail->>'phase','code',e.detail->>'code',
 'brief',case when e.event='brief_agent_completed' and e.review_id=q.review_id then e.detail->'report' end
 ) order by e.id desc)
 from tarnfield.reviews v join tarnfield.audit_events e on e.review_id=v.id
 join tarnfield.staff st on st.id=e.actor_id where v.submission_id=q.submission_id
 and (e.event like '%_agent_%' or e.event in ('superflow_progress','superflow_rejected'))) as runs,
 (select json_agg(json_build_object('revision',v.revision,'at',m.approved_at,'actor',st.name,'text',m.body) order by m.approved_at desc)
 from tarnfield.reviews v join tarnfield.broker_messages m on m.review_id=v.id
 join tarnfield.staff st on st.id=m.approved_by where v.submission_id=q.submission_id) as approvals
 from (${inboxQuery(true)}) q`,
    [reviewId]
  )
  if (!row)
    throw new IntakeFailure(
      "Review unavailable or superseded. Reopen the latest case."
    )
  const p: Packet = row.packet
  const d: Decision | null = row.decision
  const final = outcome(d)
  const handoffs: Assignment[] = row.assignments
  const owner = handoffs.at(-1)
  const sections: CaseReport["sections"] = []
  const add = (title: string, lines: Line[]) => {
    if (lines.length) sections.push({ title, lines })
  }
  const issued = p.lossPeriod?.issued
  const today = easternDay(new Date(row.generated))
  const expired =
    issued && Date.parse(today) - Date.parse(issued) > 90 * 86400000
  const status = final
    ? decisionLabels[final.action]
    : expired || row.result.finding === "HOLD"
      ? "Awaiting evidence"
      : "Ready for review"
  add("Underwriting review", [
    item("Received", date(row.received_at), p.industry),
    item(
      d ? "Reviewer" : "Case owner",
      d
        ? (reviewerName(d) ?? "Unassigned")
        : owner?.owner
          ? owner.owner + (owner.available ? "" : " (inactive)")
          : "Unassigned"
    ),
    item(
      "Saved finding",
      row.result.finding.replaceAll("_", " "),
      [row.result.guideVersion, ...row.result.ruleIds].join(" · ")
    ),
    item(
      "Evidence checks",
      row.result.issues.join(" · ") || "No issues recorded",
      expired ? "Loss report expired as of " + today + " ET" : undefined
    ),
    item(
      "Property",
      money(row.result.propertyUSD),
      "Application " +
        money(p.applicationUSD) +
        " · Schedule " +
        money(p.scheduleUSD)
    ),
    item("General liability", money(p.glUSD), "Per occurrence"),
    item(
      "Loss history",
      p.claimCount == null
        ? "Claim count unavailable"
        : String(p.claimCount) +
            (p.claimCount === 1 ? " reported claim" : " reported claims"),
      issued ? "Issued " + issued : undefined
    ),
    item(
      "Requested coverage",
      p.coverage === "both"
        ? "Property and general liability"
        : p.coverage === "gl"
          ? "General liability"
          : p.coverage === "property"
            ? "Property"
            : "Unavailable",
      "Effective " +
        (p.effectiveDate || "date unavailable") +
        " · " +
        Array.from(new Set(p.states)).join(", ")
    ),
  ])
  const decisions: Line[] = []
  if (d) {
    decisions.push(
      item(
        decisionLabels[d.action],
        d.reason,
        [d.actor, d.role, date(d.at), "Revision " + d.revision].join(" · ")
      )
    )
    for (const e of d.events)
      decisions.push(
        item(
          e.event === "referral_assigned"
            ? "Referred to " + e.assignee
            : "Resolved · " + decisionLabels[e.action],
          e.reason,
          [
            e.actor,
            e.role,
            date(e.at),
            "Revision " + (e.revision ?? d.revision),
          ].join(" · ")
        )
      )
  }
  add(
    "Human decisions and referrals",
    decisions.length
      ? decisions
      : [item("Decision", "No human decision recorded.")]
  )
  const runs: {
    revision: number
    event: string
    at: string
    actor: string
    model: string
    phase: string
    code: string
    brief?: BriefReport
  }[] = row.runs ?? []
  const brief = runs.find((r) => r.brief)?.brief
  if (brief)
    add("Latest saved AI brief · Verify against sources", [
      ...brief.sections.map((s) =>
        item(
          s.topic,
          s.sentence,
          Array.from(
            new Set(
              s.citations.map(
                (c) =>
                  c.filename + " · " + c.location + (c.match ? "" : " · Verify")
              )
            )
          ).join(" / ")
        )
      ),
      ...brief.followUps.map((f) =>
        item("Follow-up", actions[f.action], f.details.join(" · "))
      ),
    ])
  add("Current evidence", [
    ...p.attachments.map((a) => item(a.title, a.filename, a.source)),
    ...(p.confirmation
      ? [
          item(
            "Confirmation",
            p.confirmation.filename,
            p.confirmation.locator + " · " + p.confirmation.reason
          ),
        ]
      : []),
  ])
  add(
    "Evidence history",
    row.history.map((v: Revision) =>
      item(
        "Revision " + v.revision,
        v.finding.replaceAll("_", " ") + (v.reason ? " · " + v.reason : ""),
        [v.actor, date(v.at), v.source].filter(Boolean).join(" · ")
      )
    )
  )
  add(
    "Case handoffs",
    handoffs.map((a) =>
      item(
        a.owner ?? "Released",
        a.reason,
        [a.actor, date(a.at), "Revision " + a.revision].join(" · ")
      )
    )
  )
  add(
    "Approved correspondence · Saved only",
    (row.approvals ?? []).map(
      (a: { revision: number; actor: string; at: string; text: string }) =>
        item("Revision " + a.revision, a.text, a.actor + " · " + date(a.at))
    )
  )
  add(
    "AI execution history",
    runs.length
      ? runs.map((r) =>
          item(
            "Revision " + r.revision,
            [r.event.replaceAll("_", " "), r.phase, r.code]
              .filter(Boolean)
              .join(" · "),
            [date(r.at), r.actor, r.model].filter(Boolean).join(" · ")
          )
        )
      : [item("Activity", "No saved executions.")]
  )
  return {
    id: "IN-" + row.number,
    name: p.name,
    reference: p.reference,
    revision: row.revision,
    generated: date(row.generated),
    status,
    sections,
  }
}
