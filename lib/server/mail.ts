import {
  configuredBrokers,
  gmailSettings,
  gmailRequest,
  gmailAccess,
} from "./gmail-auth.ts"
import { mailAddress } from "../mail.ts"
import { scanUpload } from "./security.ts"
import { createHash, randomUUID } from "node:crypto"
import PostalMime, { addressParser } from "postal-mime"
import { z } from "zod"
import { brokerAddress, type MailItem, type MailPreview } from "../mail.ts"
import { readPacket } from "../intake/reader.ts"
import { checkSelection } from "../intake/model.ts"
import { correctEvidence } from "./follow-up.ts"
import {
  database,
  IntakeFailure,
  lockSQL,
  openReviewSQL,
  persist,
  readObject,
  withUploads,
  type Staff,
} from "./workspace.ts"
import { brokerVersion } from "../agents/broker.ts"

function requireMail(ok: unknown, reason: string): asserts ok {
  if (!ok) throw new IntakeFailure(reason)
}
const hash = (data: string | Uint8Array) =>
  createHash("sha256").update(data).digest("hex")
const assistant = (actor: Staff) =>
  requireMail(
    actor.role === "assistant",
    "Only assistants can process incoming mail."
  )
export async function unpack(file: File, allowed?: string[]) {
  requireMail(
    file instanceof File &&
      /\.eml$/i.test(file.name) &&
      file.size > 0 &&
      file.size <= 22 * 1024 * 1024,
    "Choose one synthetic .eml message up to 22 MB."
  )
  await scanUpload(file)
  const bytes = new Uint8Array(await file.arrayBuffer())
  const mail = await PostalMime.parse(bytes, {
    forceRfc822Attachments: true,
    maxNestingDepth: 10,
    maxPartCount: 32,
    maxHeadersSize: 65536,
    maxRfc822NestingDepth: 0,
  }).catch(() => null)
  requireMail(mail, "Cannot read the email. Check the MIME format and size.")
  const headers = (key: string) => mail.headers.filter((h) => h.key === key)
  const from = headers("from")
  const address = allowed
    ? mailAddress(mail.from?.address ?? "")
    : brokerAddress(mail.from?.address ?? "")
  requireMail(
    from.length === 1 &&
      addressParser(from[0].value).length === 1 &&
      address &&
      (!allowed || allowed.includes(address)),
    allowed
      ? "Sender is outside the test list."
      : "Use one synthetic broker address ending in .example."
  )
  const subject = mail.subject ?? "",
    refs = subject.match(/\bTF-\d{1,12}\b/gi)
  requireMail(
    headers("subject").length === 1 &&
      subject.length <= 250 &&
      !/[\r\n\0]/.test(subject) &&
      refs?.length === 1,
    "Use a single TF reference in the email subject."
  )
  const text = mail.text?.trim() ?? ""
  requireMail(
    text && !text.includes("\0") && Buffer.byteLength(text) <= 16384,
    "Include a short plain-text email body of up to 16 KB."
  )
  const files = mail.attachments.map((a) => {
    const name = a.filename
    requireMail(
      name &&
        name.length <= 180 &&
        !/[\\/\p{Cc}]/u.test(name) &&
        /\.(pdf|xlsx)$/i.test(name) &&
        !a.mimeType.startsWith("message/") &&
        typeof a.content !== "string",
      "Only named PDF and XLSX attachments are accepted. Remove inline images and forwarded messages."
    )
    return new File([new Uint8Array(a.content)], name)
  })
  const note = new File(
    ["From: " + address + "\nSubject: " + subject + "\n\n" + text + "\n"],
    "broker-email.txt"
  )
  const problem = checkSelection([...files, note])
  requireMail(!problem, problem ?? "Check the email files.")
  for (const attachment of files) await scanUpload(attachment)
  const messageId = mail.messageId ?? null
  requireMail(
    headers("message-id").length <= 1 &&
      (!messageId || messageId.length <= 512),
    "Invalid message identifier."
  )
  return {
    address,
    subject,
    reference: refs[0].toUpperCase(),
    files,
    note,
    messageId,
    digest: hash(bytes),
    reply:
      !!mail.inReplyTo ||
      !!mail.references ||
      /^\s*(re|fw|fwd):/i.test(subject),
  }
}

export async function receiveMail(
  file: File,
  actor: Staff,
  gmail?: { brokers: string[]; key: string; linkId: string }
) {
  assistant(actor)
  const m = await unpack(file, gmail?.brokers)
  await routeMail(m)
  const id = randomUUID()
  return withUploads(id, [{ key: "mail/" + id, file }], async () => {
    const saved = await database().query(
      `insert into tarnfield.mail_received(id,digest,message_id,sender,subject,reference,filenames,actor_id,gmail_key)
 select $1,$2,$3,$4,$5,$6,$7::text[],id,$9 from tarnfield.staff where ($10::uuid is null or exists(select 1 from tarnfield.gmail_link where id=$10)) and id=$8 and role='assistant' and active
 on conflict do nothing returning id`,
      [
        id,
        m.digest,
        m.messageId,
        m.address,
        m.subject,
        m.reference,
        m.files.map((f) => f.name),
        actor.id,
        gmail?.key ?? null,
        gmail?.linkId ?? null,
      ]
    )
    requireMail(
      saved.length,
      "This message is already in Broker mail or your access changed."
    )
    return { id }
  })
}

export async function mailbox(): Promise<MailItem[]> {
  const rows = await database().query(`select * from (
 select i.id,case when a.mail_id is null then 'received' else 'applied' end as status,
 i.subject,i.sender as address,i.reference,coalesce(a.applied_at,i.received_at) as at,st.name as actor,
 i.filenames,s.id as submission,s.number::text,r.revision,null::text as text,a.reason,
 r.id as review,null::text as "approvedBy",null::timestamptz as "approvedAt", i.gmail_key is not null as gmail
 from tarnfield.mail_received i left join tarnfield.mail_applied a on a.mail_id=i.id
 join tarnfield.staff st on st.id=coalesce(a.actor_id,i.actor_id)
 left join tarnfield.reviews r on r.id=a.review_id left join tarnfield.submissions s on s.id=r.submission_id
 union all
 select b.id,case when ga.approval_id is not null then 'accepted' when gr.approval_id is not null then 'uncertain' when o.approval_id is not null then 'simulated' when ${openReviewSQL} then 'approved' else 'closed' end,
 substr(split_part(b.body,E'\\n',1),10),coalesce(gr.recipient,o.recipient,r.packet->>'sender'),s.reference,coalesce(ga.recorded_at,gr.requested_at,o.recorded_at,b.approved_at),
 coalesce(dispatcher.name,approver.name),array[]::text[],s.id,s.number::text,r.revision,b.body,null,r.id,approver.name,b.approved_at,gr.approval_id is not null
 from tarnfield.broker_messages b join tarnfield.reviews r on r.id=b.review_id
 join tarnfield.submissions s on s.id=r.submission_id join tarnfield.staff approver on approver.id=b.approved_by
 left join tarnfield.gmail_release gr on gr.approval_id=b.id left join tarnfield.gmail_accepted ga on ga.approval_id=b.id
 left join tarnfield.pilot_outbox o on o.approval_id=b.id left join tarnfield.staff dispatcher on dispatcher.id=coalesce(gr.actor_id,o.actor_id)
 ) messages order by at desc,id`)
  const mail = rows as MailItem[]
  if (mail.some((m) => m.status === "approved" && !brokerAddress(m.address))) {
    const cfg =
      process.env.GMAIL_SEND_ENABLED === "1" ? configuredBrokers() : []
    for (const item of mail)
      if (item.status === "approved")
        item.eligible = cfg.includes(mailAddress(item.address))
  }
  return mail
}

const approvedDraftSQL = ` from tarnfield.reviews r join tarnfield.broker_messages b on b.review_id=r.id
 join tarnfield.staff st on st.id=$4 and st.active and st.role=$5 and st.role in ('assistant','underwriter','senior','cuo')
 cross join lateral (select event,detail from tarnfield.audit_events where review_id=r.id
 and event in ('broker_agent_started','broker_agent_completed','broker_agent_failed') order by id desc limit 1) latest
 where r.id=$1 and b.id=$2 and ${openReviewSQL}
 and latest.event='broker_agent_completed' and latest.detail->>'version'=$6 and latest.detail->>'runId'=b.id::text
 and b.body='Subject: '||(latest.detail#>>'{report,draft,subject}')||E'\\n\\n'||(latest.detail#>>'{report,draft,body}')`
// A second human action releases only the immutable approved message.
// Serialize against evidence corrections and decisions on the same case.
export async function dispatch(raw: unknown, actor: Staff) {
  const parsed = z
    .strictObject({
      reviewId: z.uuid(),
      approvalId: z.uuid(),
      recipient: z.string().max(160),
    })
    .safeParse(raw)
  requireMail(
    parsed.success &&
      ["assistant", "underwriter", "senior", "cuo"].includes(actor.role),
    "Check the approved message and your access."
  )
  const { reviewId, approvalId, recipient } = parsed.data
  const sql = database()
  const [row] = await sql.query(
    "select packet->>'sender' as sender from tarnfield.reviews where id=$1",
    [reviewId]
  )
  requireMail(
    row && recipient && brokerAddress(row.sender ?? "") === recipient,
    "Check the original synthetic broker address."
  )
  const [, added] = await sql.transaction([
    sql.query(lockSQL, [reviewId]),
    sql.query(
      `
 insert into tarnfield.pilot_outbox(approval_id,recipient,actor_id)
 select b.id,$3,st.id ${approvedDraftSQL}
 on conflict do nothing returning approval_id`,
      [reviewId, approvalId, recipient, actor.id, actor.role, brokerVersion]
    ),
  ])
  requireMail(
    added.length,
    "Already in the outbox or the approval is no longer current. Refresh Broker mail."
  )
  return { simulated: true }
}

const request = z.strictObject({
  id: z.uuid(),
  reason: z
    .string()
    .trim()
    .min(1)
    .max(800)
    .regex(/^[^\0]*$/),
  token: z.string().length(64).optional(),
})
export async function processMail(
  raw: unknown,
  actor: Staff,
  save: boolean,
  queueFlow = false
) {
  assistant(actor)
  const parsed = request.safeParse(raw)
  requireMail(
    parsed.success,
    "Record how you independently verified the sender and evidence."
  )
  const { id, reason, token } = parsed.data
  const db = database()
  const [receipt] = await db.query(
    "select digest,sender,gmail_key from tarnfield.mail_received where id=$1 and not exists(select from tarnfield.mail_applied where mail_id=$1)",
    [id]
  )
  requireMail(
    receipt,
    "Mail unavailable or already applied. Refresh Broker mail."
  )
  const bytes = await readObject("mail/" + id, receipt.digest)
  const m = await unpack(
    new File([new Uint8Array(bytes)], "received.eml"),
    receipt.gmail_key ? [receipt.sender] : undefined
  )
  const target = await routeMail(m)
  const receiptData = { id, reason }
  let preview: MailPreview, form: FormData | undefined
  if (target) {
    requireMail(
      m.files.length <= 1 &&
        !(
          m.files.length &&
          /^confirmed property value:/im.test(await m.note.text())
        ),
      "Review only one correction at a time. Request separate replies."
    )
    form = new FormData()
    form.set("reviewId", target.id)
    form.set("reason", reason)
    form.set("file", m.files[0] ?? m.note)
    const correction = await correctEvidence(form, actor, false)
    if (!("token" in correction))
      throw new IntakeFailure("Preview unavailable.")
    preview = {
      title: "IN-" + target.number + " · " + target.applicant,
      correction,
      token: hash(
        JSON.stringify([id, actor.id, reason, target.id, correction.token])
      ),
    }
  } else {
    requireMail(
      !m.reply && m.files.length,
      "No matching submission. Verify the sender and reference before applying a reply."
    )
    const packet = await readPacket([...m.files, m.note]).catch(() => null)
    requireMail(
      packet &&
        packet.name &&
        packet.reference === m.reference &&
        packet.attachments.some((a) => a.kind === "application"),
      "A new submission needs a matching readable application and reference."
    )
    preview = {
      title: "New submission · " + packet.name,
      summary: packet.attachments
        .map((a) => a.title + " · " + a.filename)
        .join("\n"),
      token: hash(JSON.stringify([id, actor.id, reason, packet.fingerprint])),
    }
  }
  if (!save) return preview
  requireMail(
    token === preview.token,
    "The message, case or verification changed. Preview again."
  )
  if (form && preview.correction) {
    form.set("token", preview.correction.token)
    return correctEvidence(form, actor, true, queueFlow, receiptData)
  }
  return persist([...m.files, m.note], "", actor, queueFlow, receiptData)
}

async function routeMail(m: Awaited<ReturnType<typeof unpack>>) {
  const cases = await database().query(
    `select r.id,r.packet->>'sender' as sender,s.number,s.applicant from tarnfield.submissions s
 join lateral (select id,packet from tarnfield.reviews where submission_id=s.id order by revision desc limit 1) r on true
 where upper(s.reference)=$1`,
    [m.reference]
  )
  const matched = cases.filter((c) => mailAddress(c.sender ?? "") === m.address)
  if (!cases.length) {
    requireMail(
      !m.reply && m.files.length,
      "No matching submission. Verify the sender and reference before applying a reply."
    )
    return null
  }
  requireMail(
    matched.length === 1,
    matched.length
      ? "Multiple cases match. Check the original case and add corrected evidence there."
      : "Sender does not match the broker on file. Verify the source independently."
  )
  return matched[0]
}
export async function inspectMail(file: File) {
  const m = await unpack(file)
  const target = await routeMail(m)
  return {
    subject: m.subject,
    sender: m.address,
    text: await m.note.text(),
    files: m.files.map((f) => f.name),
    match: target
      ? "IN-" + target.number + " · " + target.applicant
      : "New submission",
  }
}
export async function mailSource(id: string) {
  requireMail(z.uuid().safeParse(id).success, "Invalid email reference.")
  const [row] = await database().query(
    "select digest from tarnfield.mail_received where id=$1",
    [id]
  )
  requireMail(row, "Email unavailable.")
  return readObject("mail/" + id, row.digest)
}

// Gmail only receives the immutable draft, never content supplied by the client.
export function encodeMessage(from: string, to: string, approved: string) {
  const parts = /^Subject: ([^\r\n]+)\n\n([\s\S]+)$/.exec(approved)
  requireMail(
    parts && !/[\r\n]/.test(from + to),
    "Check the approved subject and addresses."
  )
  const words = parts[1].match(/.{1,10}/gu)
  requireMail(words, "Missing subject.")
  const subject = words
    .map((w) => "=?UTF-8?B?" + Buffer.from(w).toString("base64") + "?=")
    .join("\r\n ")
  const data = Buffer.from(parts[2])
    .toString("base64")
    .match(/.{1,76}/g)
    ?.join("\r\n")
  const mime = [
    "From: " + from,
    "To: " + to,
    "Subject: " + subject,
    "MIME-Version: 1.0",
    "Content-Type: text/plain; charset=UTF-8",
    "Content-Transfer-Encoding: base64",
    "",
    data,
  ].join("\r\n")
  return Buffer.from(mime).toString("base64url")
}
export async function sendGmail(raw: unknown, actor: Staff) {
  const parsed = z
    .strictObject({
      reviewId: z.uuid(),
      approvalId: z.uuid(),
      recipient: z.string().max(160),
      confirm: z.literal(true),
    })
    .safeParse(raw)
  requireMail(
    parsed.success &&
      ["assistant", "underwriter", "senior", "cuo"].includes(actor.role),
    "Confirm delivery of an approved message."
  )
  const { reviewId, approvalId, recipient } = parsed.data
  const cfg = gmailSettings()
  requireMail(
    cfg.enabled && cfg.brokers.includes(recipient),
    "This address is not enabled for Gmail delivery."
  )
  const sql = database()
  const [candidate] = await sql.query(
    "select r.packet->>'sender' as sender,b.body from tarnfield.reviews r join tarnfield.broker_messages b on b.review_id=r.id where r.id=$1 and b.id=$2",
    [reviewId, approvalId]
  )
  requireMail(
    candidate && mailAddress(candidate.sender ?? "") === recipient,
    "The recipient or approval changed. Refresh Broker mail."
  )
  const message = encodeMessage(cfg.account, recipient, candidate.body)
  const { access, linkId } = await gmailAccess(true)
  const [, claimed] = await sql.transaction([
    sql.query(lockSQL, [reviewId]),
    sql.query(
      `insert into tarnfield.gmail_release(approval_id,recipient,actor_id,account)
 select b.id,$3,st.id,$7 ${approvedDraftSQL}
 and exists(select 1 from tarnfield.gmail_link g where g.id=$8 and g.account=$7 and g.can_send and b.approved_at>=g.connected_at)
 and not exists(select from tarnfield.pilot_outbox where approval_id=b.id)
 on conflict do nothing returning approval_id`,
      [
        reviewId,
        approvalId,
        recipient,
        actor.id,
        actor.role,
        brokerVersion,
        cfg.account,
        linkId,
      ]
    ),
  ])
  requireMail(
    claimed.length,
    "This draft was already released, changed or approved before the connection. Check history."
  )
  try {
    const sent = await gmailRequest(access, "messages/send", { raw: message })
    requireMail(typeof sent.id === "string" && sent.id, "Check Gmail.")
    await sql.query(
      "insert into tarnfield.gmail_accepted(approval_id,provider_id) values($1,$2)",
      [approvalId, sent.id]
    )
    return { accepted: true }
  } catch {
    throw new IntakeFailure(
      "Delivery unconfirmed. Check Gmail Sent and refresh History. This approval cannot be sent again."
    )
  }
}

export async function readMailText(id: string) {
  const data = await mailSource(id)
  const [receipt] = await database().query(
    "select sender from tarnfield.mail_received where id=$1",
    [id]
  )
  const m = await unpack(new File([new Uint8Array(data)], "original.eml"), [
    receipt.sender,
  ])
  return { text: await m.note.text() }
}
