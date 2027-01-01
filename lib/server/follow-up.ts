import { randomUUID } from "node:crypto"
import { z } from "zod"
import { guide } from "../../reference/appetite.ts"
import { brokerVersion } from "../agents/broker.ts"
import {
  citations,
  applyReceipt,
  type Receipt,
  database,
  openReviewSQL,
  decisionReviewSQL,
  latestReviewSQL,
  download,
  IntakeFailure,
  listInbox,
  lockSQL,
  withUploads,
  type Staff,
} from "./workspace.ts"
import { prepareCorrection, type CurrentReview } from "./correction.ts"

// Recheck the current review after taking the submission lock.
const openReview = `r.id=$1 and ${openReviewSQL}`
const stale =
  "This action is no longer available. Refresh the inbox to check the current review."

const approvalSchema = z.strictObject({
  reviewId: z.uuid(),
  runId: z.uuid(),
  subject: z.string().min(1).max(250),
  body: z.string().min(1).max(4000),
})
// One approval per saved draft. Its immutable run ID is the message ID.
// Both strings must match the current completed run, including whitespace.
const approveSQL = `insert into tarnfield.broker_messages(id,review_id,body,approved_by)
 select $3::uuid,r.id,'Subject: '||(b.draft->>'subject')||E'\\n\\n'||(b.draft->>'body'),st.id
 from tarnfield.reviews r join tarnfield.staff st on st.id=$2 and st.active and st.role in ('assistant','underwriter','senior','cuo')
 cross join lateral (
   select event,detail->>'runId' as run,detail#>'{report,draft}' as draft
   from tarnfield.audit_events where review_id=r.id and event in ('broker_agent_started','broker_agent_completed','broker_agent_failed')
    and detail->>'version'=$4 order by id desc limit 1
 ) b
 where ${openReview}
 and b.event='broker_agent_completed' and b.run=$3::uuid::text
 and b.draft->>'subject'=$5 and b.draft->>'body'=$6
 and not exists(select from tarnfield.broker_messages where review_id=r.id)
 on conflict do nothing returning id`

export async function approveDraft(raw: unknown, actor: Staff) {
  const parsed = approvalSchema.safeParse(raw)
  if (!parsed.success || actor.role === "compliance")
    throw new IntakeFailure("Check the saved draft and staff role.")
  const { reviewId, runId, subject, body } = parsed.data
  const sql = database()
  const [locked, inserted] = await sql.transaction([
    sql.query(lockSQL, [reviewId]),
    sql.query(approveSQL, [
      reviewId,
      actor.id,
      runId,
      brokerVersion,
      subject,
      body,
    ]),
  ])
  if (!inserted.length) throw new IntakeFailure(stale)
  return (await listInbox(locked[0].id))[0]
}

// A referral permits precisely one kind of correction after the initial
// decision. Use the same predicate when reading and again under the lock.
const todaySQL = "(now() at time zone 'America/New_York')::date"
const correctableSQL = `r.id=$1 and ${latestReviewSQL} and (
 d.review_id is null or (
   d.action='refer' and (r.packet#>>'{lossPeriod,issued}')::date < ${todaySQL}-90
   and not exists(select from tarnfield.audit_events
     where review_id=d.review_id and event='referral_resolved')
 ))`
const currentSQL = `select r.id,r.submission_id,r.packet,r.revision,r.result,d.review_id as referral_id,
 (select jsonb_object_agg(d.sha256,d.id) from tarnfield.documents d where d.submission_id=r.submission_id) as docs
 from tarnfield.reviews r left join tarnfield.decisions d on d.review_id=${decisionReviewSQL}
 where ${correctableSQL}`

// Do not insert even the document row when a competing action wins the lock.
const revisionSQL = `with revised as (
 insert into tarnfield.reviews(id,submission_id,revision,guide_version,reviewed_on,packet,result)
 select $3,r.submission_id,r.revision+1,g.version,$4,$5::jsonb,$6::jsonb
 from tarnfield.reviews r
 join tarnfield.staff st on st.id=$2 and st.active and st.role='assistant'
 join tarnfield.guide_versions g on g.version=$7 and g.rules=$8::jsonb
 left join tarnfield.decisions d on d.review_id=${decisionReviewSQL}
 where ${correctableSQL} and r.submission_id=$9
 and d.review_id is not distinct from $18::uuid
 and (d.review_id is null or (
   $11::text='loss' and $4::date=${todaySQL}
   and ($5::jsonb#>>'{lossPeriod,issued}')::date between ${todaySQL}-90 and ${todaySQL}
   and $6::jsonb->>'finding'<>'HOLD' and jsonb_array_length($6::jsonb->'issues')=0
 ))
 returning id,submission_id
), added as (
 insert into tarnfield.documents(id,submission_id,kind,filename,object_key,sha256,byte_length)
 select $10,submission_id,$11,$12,$13,$14,$15 from revised returning id
), cited as (
 insert into tarnfield.evidence(submission_id,review_id,document_id,field,value,locator)
 select r.submission_id,r.id,f.document,f.field,f.value,f.locator from revised r cross join added
 cross join jsonb_to_recordset($16::jsonb) as f(document uuid,field text,value jsonb,locator text)
)
insert into tarnfield.audit_events(review_id,actor_id,event,detail)
 select revised.id,$2,'evidence_corrected',$17::jsonb from revised cross join added returning review_id`

function revisionValues(
  base: CurrentReview,
  change: Awaited<ReturnType<typeof prepareCorrection>>,
  actor: Staff,
  size: number,
  queueFlow: boolean
) {
  const { packet, attachment, reason, day, preview } = change
  const id = randomUUID(),
    reviewId = randomUUID()
  const key = "intake/" + base.submission_id + "/" + id
  const ids = { ...base.docs, [attachment.hash]: id }
  const facts = packet.attachments.flatMap((doc) =>
    citations(doc, packet).map((f) => ({ ...f, document: ids[doc.hash] }))
  )
  const confirmation = packet.confirmation
  if (confirmation)
    facts.push({
      document: ids[confirmation.evidenceId],
      field: "confirmation",
      value: confirmation.amountUSD,
      locator: confirmation.locator,
    })
  const detail = {
    queueFlow: queueFlow && !base.referral_id,
    previousReviewId: base.id,
    referralReviewId: base.referral_id,
    reason,
    filename: attachment.filename,
    documentId: id,
    kind: attachment.kind,
    finding: preview.result.finding,
    changes: preview.changes,
  }
  return {
    key,
    params: [
      base.id,
      actor.id,
      reviewId,
      day,
      JSON.stringify(packet),
      JSON.stringify(preview.result),
      guide.version,
      JSON.stringify(guide),
      base.submission_id,
      id,
      attachment.kind,
      attachment.filename,
      key,
      attachment.hash,
      size,
      JSON.stringify(facts),
      JSON.stringify(detail),
      base.referral_id,
    ],
  }
}

export async function correctEvidence(
  form: FormData,
  actor: Staff,
  save: boolean,
  queueFlow = false,
  receipt?: Receipt
) {
  const reviewId = form.get("reviewId"),
    reason = form.get("reason"),
    file = form.get("file")
  if (
    actor.role !== "assistant" ||
    !z.uuid().safeParse(reviewId).success ||
    typeof reason !== "string" ||
    !(file instanceof File) ||
    form.getAll("file").length !== 1
  )
    throw new IntakeFailure(
      "Choose one file and record your verification reason."
    )
  const sql = database()
  const [row] = await sql.query(currentSQL, [reviewId])
  if (!row) throw new IntakeFailure(stale)
  const base = row as CurrentReview
  const change = await prepareCorrection(base, file, reason, actor, download)
  if (!save) return change.preview
  if (form.get("token") !== change.preview.token)
    throw new IntakeFailure(
      "The evidence or review changed. Preview the correction again."
    )
  const { key, params } = revisionValues(
    base,
    change,
    actor,
    file.size,
    queueFlow
  )
  await withUploads(base.submission_id, [{ file, key }], async () => {
    const [, saved] = await sql.transaction([
      sql.query(lockSQL, [base.id]),
      sql.query(revisionSQL, params),
      ...(receipt
        ? [applyReceipt(sql, receipt, params[2] as string, actor)]
        : []),
    ])
    if (!saved.length) throw new IntakeFailure(stale)
  })
  return (await listInbox(base.submission_id))[0]
}
