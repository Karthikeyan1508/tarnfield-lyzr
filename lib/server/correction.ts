import { scanUpload } from "./security.ts"
import { createHash } from "node:crypto"
import { amount, readPacket } from "../intake/reader.ts"
import {
  checkSelection,
  type Packet,
  type CorrectionPreview,
  type Attachment,
} from "../intake/model.ts"
import { assess, usd } from "../submissions.ts"
import { easternDay } from "../../reference/appetite.ts"
import { IntakeFailure, type Staff } from "./workspace.ts"

export type CurrentReview = {
  id: string
  submission_id: string
  referral_id: string | null
  revision: number
  packet: Packet
  result: CorrectionPreview["result"]
  docs: Record<string, string>
}
const hash = (data: string | Uint8Array) =>
  createHash("sha256").update(data).digest("hex")
function requireEvidence(ok: unknown, message: string): asserts ok {
  if (!ok) throw new IntakeFailure(message)
}
function email(s: string) {
  return (
    s.match(/<([^<>\s]+@[^<>\s]+)>$/)?.[1]?.toLowerCase() ??
    (/^[^<>\s]+@[^<>\s]+$/.test(s) ? s.toLowerCase() : "")
  )
}

function confirm(
  text: string,
  base: CurrentReview,
  actor: Staff,
  reason: string,
  filename: string,
  evidenceId: string
) {
  const { packet } = base
  requireEvidence(
    base.result.issues.includes("VALUE_CONFLICT") && !packet.confirmation,
    "This review has no unresolved property conflict."
  )
  const lines = text.split(/\r?\n/).map((l) => l.trim())
  const from = lines.filter((l) => /^from:/i.test(l))
  const subject = lines.filter((l) => /^subject:/i.test(l))
  const separator = lines.indexOf("")
  requireEvidence(
    separator > 0 &&
      lines.indexOf(from[0]) < separator &&
      lines.indexOf(subject[0]) < separator,
    "Include From and Subject headers above the reply."
  )
  const refs = subject[0]?.match(/\bTF-\d+\b/gi)
  requireEvidence(
    from.length === 1 &&
      email(packet.sender) &&
      email(from[0].slice(5).trim()) === email(packet.sender),
    "The From address must match the broker on file."
  )
  requireEvidence(
    subject.length === 1 &&
      refs?.length === 1 &&
      refs[0].toUpperCase() === packet.reference,
    "The Subject must identify only this submission."
  )
  const matches = lines.filter((l) => /^confirmed property value:/i.test(l))
  const value =
    matches.length === 1 ? amount(matches[0].split(":")[1]?.trim() ?? "") : null
  requireEvidence(
    matches.length === 1 &&
      lines.indexOf(matches[0]) > separator &&
      matches[0].split(":").length === 2 &&
      value &&
      [packet.applicationUSD, packet.scheduleUSD].includes(value),
    "Include one Confirmed property value line with an original total."
  )
  return {
    amountUSD: value,
    actorId: actor.id,
    evidenceId,
    reason,
    filename,
    locator: "Line " + (lines.indexOf(matches[0]) + 1),
  }
}

function differences(before: Packet, after: Packet) {
  const rows: CorrectionPreview["changes"] = []
  function compare(label: string, old: unknown, next: unknown) {
    const display = (v: unknown) =>
      Array.isArray(v) ? v.join(", ") : String(v ?? "Missing") || "Missing"
    if (display(old) !== display(next))
      rows.push({ label, before: display(old), after: display(next) })
  }
  const money = (v?: number | null) => (v == null ? null : usd(v))
  compare(
    "Confirmed value",
    money(before.confirmation?.amountUSD),
    money(after.confirmation?.amountUSD)
  )
  compare(
    "Application",
    money(before.applicationUSD),
    money(after.applicationUSD)
  )
  compare("Schedule", money(before.scheduleUSD), money(after.scheduleUSD))
  compare("Annual revenue", money(before.revenueUSD), money(after.revenueUSD))
  compare("Liability limit", money(before.glUSD), money(after.glUSD))
  compare("Operations", before.industry, after.industry)
  compare("Construction", before.construction, after.construction)
  compare("States", before.states, after.states)
  compare("Effective date", before.effectiveDate, after.effectiveDate)
  compare("Coverage", before.coverage, after.coverage)
  compare("Claims", before.claimCount, after.claimCount)
  for (const key of ["from", "through", "issued"] as const)
    compare(
      "Loss report " + key,
      before.lossPeriod?.[key],
      after.lossPeriod?.[key]
    )
  return rows
}

export async function prepareCorrection(
  base: CurrentReview,
  file: File,
  note: string,
  actor: Staff,
  load: (id: string) => Promise<Uint8Array | null>,
  day = easternDay()
) {
  const reason = note.trim()
  requireEvidence(
    actor.role === "assistant",
    "Only assistants can verify corrections."
  )
  requireEvidence(
    reason.length > 0 && reason.length <= 800 && !reason.includes("\0"),
    "Record why you verified this evidence in 1–800 characters."
  )
  const problem = checkSelection([file])
  if (problem) throw new IntakeFailure(problem)
  requireEvidence(
    file.name.length <= 180 &&
      !/[\\/]/.test(file.name) &&
      !Array.from(file.name).some((ch) => ch.charCodeAt(0) < 32),
    "Choose a shorter, valid filename."
  )
  await scanUpload(file)
  const bytes = new Uint8Array(await file.arrayBuffer())
  const digest = hash(bytes)
  requireEvidence(
    !base.docs[digest],
    "This document is already on file, including previous revisions."
  )
  if (base.referral_id)
    requireEvidence(
      /\.pdf$/i.test(file.name),
      "Refresh a referral with a new loss history PDF only."
    )
  const original = base.packet
  let packet: Packet,
    attachment: Attachment,
    excerpt = ""
  if (/\.txt$/i.test(file.name)) {
    requireEvidence(
      bytes.length <= 16384 && !bytes.includes(0),
      "Choose a short UTF-8 broker reply."
    )
    try {
      excerpt = new TextDecoder("utf-8", { fatal: true }).decode(bytes)
    } catch {
      throw new IntakeFailure("Choose a readable UTF-8 reply.")
    }
    const confirmation = confirm(
      excerpt,
      base,
      actor,
      reason,
      file.name,
      digest
    )
    attachment = {
      hash: digest,
      filename: file.name,
      title: "Broker confirmation",
      kind: "note",
      source: confirmation.locator,
    }
    packet = { ...original, confirmation }
  } else {
    const single = await readPacket([file], original.name).catch(() => null)
    requireEvidence(
      single &&
        ["application", "schedule", "loss"].includes(
          single.attachments[0]?.kind
        ),
      "Use a supported application, schedule or loss history for the same applicant and reference."
    )
    attachment = single.attachments[0]
    if (base.referral_id)
      requireEvidence(
        attachment.kind === "loss",
        "Refresh a referral with a new loss history PDF only."
      )
    requireEvidence(
      original.reference && single.reference === original.reference,
      "The corrected file must carry this submission’s reference."
    )
    const retained = original.attachments.filter(
      (d) => d.kind !== attachment.kind
    )
    const files = await Promise.all(
      retained.map(async (d) => {
        const data = await load(base.docs[d.hash])
        requireEvidence(
          data && hash(data) === d.hash,
          "A saved original could not be verified."
        )
        return new File([new Uint8Array(data)], d.filename)
      })
    )
    const merged = await readPacket([...files, file]).catch(() => null)
    requireEvidence(
      merged &&
        merged.name.trim().toLowerCase() ===
          original.name.trim().toLowerCase() &&
        merged.reference === original.reference,
      "Check the applicant, reference, filenames and document limits against the current submission."
    )
    packet = merged
    if (attachment.kind === "loss" && original.confirmation)
      packet.confirmation = original.confirmation
  }
  packet.fingerprint = [
    ...packet.attachments.map((a) => a.hash),
    ...(packet.confirmation ? [packet.confirmation.evidenceId] : []),
  ]
    .sort()
    .join(".")
  const { result, messages } = assess(packet, day)
  if (base.referral_id) {
    requireEvidence(
      result.finding !== "HOLD" && result.issues.length === 0,
      "Upload a complete five-year loss history for the same coverage, issued within the last 90 days. " +
        messages.join(" ")
    )
    requireEvidence(
      result.guideVersion === base.result.guideVersion &&
        result.propertyUSD === base.result.propertyUSD &&
        result.finding === base.result.finding,
      "The guide or underlying risk changed. This referral requires manual review."
    )
  }
  const revision = base.revision + 1
  const token = hash(
    JSON.stringify([
      base.id,
      base.referral_id,
      actor.id,
      reason,
      file.name,
      digest,
      packet.fingerprint,
      result,
      day,
    ])
  )
  const preview: CorrectionPreview = {
    revision,
    token,
    title: attachment.title,
    filename: file.name,
    excerpt,
    result,
    messages,
    changes: differences(original, packet),
  }
  return { attachment, packet, reason, day, preview }
}
