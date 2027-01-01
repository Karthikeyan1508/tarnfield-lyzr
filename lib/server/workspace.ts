import { scanUpload } from "./security.ts"
import { createHash, randomUUID } from "node:crypto"
import { neon } from "@neondatabase/serverless"
import {
  S3Client,
  PutObjectCommand,
  GetObjectCommand,
  DeleteObjectCommand,
} from "@aws-sdk/client-s3"
import { NodeHttpHandler } from "@smithy/node-http-handler"
import { HttpsProxyAgent } from "https-proxy-agent"
import { parseDate, readPacket } from "../intake/reader.ts"
import {
  checkSelection,
  type Attachment,
  type Packet,
} from "../intake/model.ts"
import { assess } from "../submissions.ts"
import { easternDay, guide } from "../../reference/appetite.ts"

const bucket = "uploads"
const required = [
  "DATABASE_URL",
  "AWS_ACCESS_KEY_ID",
  "AWS_SECRET_ACCESS_KEY",
  "AWS_ENDPOINT_URL_S3",
  "AWS_REGION",
]
export function mode() {
  if (!process.env.DATABASE_URL && !process.env.AWS_ENDPOINT_URL_S3)
    return "demo"
  return required.every((k) => process.env[k]) ? "connected" : "incomplete"
}
export function database() {
  return neon(process.env.DATABASE_URL!, {
    fetchOptions: { cache: "no-store", signal: AbortSignal.timeout(30000) },
  })
}
let client: S3Client | undefined
function storage() {
  const proxy = process.env.HTTPS_PROXY
  return (client ??= new S3Client({
    endpoint: process.env.AWS_ENDPOINT_URL_S3,
    region: process.env.AWS_REGION,
    forcePathStyle: true,
    requestChecksumCalculation: "WHEN_REQUIRED",
    responseChecksumValidation: "WHEN_REQUIRED",
    requestHandler: new NodeHttpHandler({
      connectionTimeout: 10000,
      requestTimeout: 30000,
      ...(proxy ? { httpsAgent: new HttpsProxyAgent(proxy) } : {}),
    }),
  }))
}
function digest(data: string | Uint8Array) {
  return createHash("sha256").update(data).digest("hex")
}
export class IntakeFailure extends Error {}
export type Staff = {
  id: string
  name: string
  role: string
  administrator?: boolean
}
export async function authenticate(key: string): Promise<Staff | undefined> {
  if (!/^[0-9a-f]{64}$/.test(key)) return
  const [staff] = await database().query(
    "select id,name,role,(role='compliance' and exists(select from tarnfield.administrators a where a.staff_id=s.id)) as administrator from tarnfield.staff s where access_hash=$1 and active",
    [digest(key)]
  )
  return staff as Staff | undefined
}
export const lockSQL = `select s.id from tarnfield.submissions s
 join tarnfield.reviews r on r.submission_id=s.id where r.id=$1 for update of s`
// A referral stays on the revision that the human actually reviewed. New
// loss reports advance the evidence revision without creating a new decision.
// All callers use r for the review and check the latest revision separately.
export const decisionReviewSQL = `(select original.id from tarnfield.reviews original
 join tarnfield.decisions initial on initial.review_id=original.id
 where original.submission_id=r.submission_id order by original.revision limit 1)`

export const latestReviewSQL = `not exists(select from tarnfield.reviews newer
 where newer.submission_id=r.submission_id and newer.revision>r.revision)`
export const openReviewSQL = `${latestReviewSQL} and ${decisionReviewSQL} is null`

// Ownership belongs to the submission. Each event keeps its evidence revision.
export const ownerEventsSQL = `select e.id,e.detail,e.occurred_at from tarnfield.reviews v
 join tarnfield.audit_events e on e.review_id=v.id
 where v.submission_id=r.submission_id and e.event='case_assigned'`

// Independently cap open work, unresolved referrals and final outcomes.
export function inboxQuery(byReview = false) {
  return `with queue as (
 select s.id,r.id as review_id,d.review_id as decision_id,
 row_number() over (partition by case when d.review_id is null then 'open'
   when d.action='refer' and resolution.at is null then 'pending' else 'closed' end
   order by coalesce(resolution.at,case when d.action<>'refer' then d.decided_at end) desc,
   d.decided_at,s.received_at,s.number) as position
 from tarnfield.submissions s
 cross join lateral (select id,submission_id from tarnfield.reviews where submission_id=s.id order by revision desc limit 1) r
 left join tarnfield.decisions d on d.review_id=${decisionReviewSQL}
 left join lateral (select occurred_at as at from tarnfield.audit_events
   where review_id=d.review_id and event='referral_resolved' order by id desc limit 1) resolution on d.action='refer'
 where ${byReview ? "r.id=$1" : "($1::uuid is null or s.id=$1)"}
)
select s.id as submission_id,s.number,s.received_at,a.name as author,
 (select coalesce(jsonb_agg(o.detail || jsonb_build_object(
   'id',o.id::text,'at',o.occurred_at,'available',coalesce(person.active and person.role in ('underwriter','senior','cuo'),false))
   order by o.id),'[]'::jsonb)
  from (${ownerEventsSQL}) o
  left join tarnfield.staff person on person.id=(o.detail->>'ownerId')::uuid) as assignments,
 r.id as review_id,r.revision,r.packet,r.result,r.reviewed_on::text,
 case when d.review_id is not null then jsonb_build_object(
 'revision',(select revision from tarnfield.reviews where id=d.review_id),
 'actorId',d.actor_id,'events',coalesce((select jsonb_agg(
    e.detail || jsonb_build_object('id',e.id::text,'event',e.event,'at',e.occurred_at,'actorId',e.actor_id) order by e.id)
    from tarnfield.audit_events e where e.review_id=d.review_id and e.event in ('referral_assigned','referral_resolved')),'[]'::jsonb),
 'actor',reviewer.name,'role',d.actor_role,'action',d.action,'reason',d.reason,'at',d.decided_at) end as decision,
 (select jsonb_object_agg(d.sha256,d.id) from tarnfield.documents d where d.submission_id=s.id) as docs,
 (select coalesce(jsonb_agg(jsonb_build_object('title', 'Earlier '||d.kind, 'filename',d.filename,'source','Superseded evidence','documentId',d.id) order by d.filename),'[]')
  from tarnfield.documents d where d.submission_id=s.id
  and not exists(select from jsonb_array_elements(r.packet->'attachments') x where x->>'hash'=d.sha256)
  and d.sha256 is distinct from r.packet#>>'{confirmation,evidenceId}') as archived,
 (select jsonb_agg(jsonb_build_object(
    'issued',v.packet#>>'{lossPeriod,issued}','claimCount',v.packet->'claimCount',
    'revision',v.revision,'at',v.created_at,'actor',coalesce(st.name,a.name),
    'reason',e.detail->>'reason','source',e.detail->>'filename','finding',v.result->>'finding',
    'applicationUSD',v.packet->'applicationUSD','scheduleUSD',v.packet->'scheduleUSD','propertyUSD',v.result->'propertyUSD',
    'approval',(select jsonb_build_object('runId',m.id,'actor',h.name,'at',m.approved_at,'text',m.body)
     from tarnfield.broker_messages m join tarnfield.staff h on h.id=m.approved_by where m.review_id=v.id order by m.approved_at desc limit 1)
  ) order by v.revision desc)
  from tarnfield.reviews v left join tarnfield.audit_events e on e.review_id=v.id and e.event='evidence_corrected'
  left join tarnfield.staff st on st.id=e.actor_id where v.submission_id=s.id) as history
 from queue q join tarnfield.submissions s on s.id=q.id join tarnfield.staff a on a.id=s.created_by
 join tarnfield.reviews r on r.id=q.review_id
 left join tarnfield.decisions d on d.review_id=q.decision_id
 left join tarnfield.staff reviewer on reviewer.id=d.actor_id
 where q.position<=200
 order by d.decided_at desc nulls first,s.received_at,s.number`
}
export async function listInbox(submissionId?: string) {
  const rows = await database().query(inboxQuery(), [submissionId ?? null])
  return rows.map((row) => ({
    id: "IN-" + row.number,
    receivedAt: new Date(row.received_at).toISOString(),
    packet: row.packet,
    remote: {
      author: row.author,
      assignments: row.assignments,
      decision: row.decision,
      docs: row.docs,
      result: row.result,
      reviewedOn: row.reviewed_on,
      reviewId: row.review_id,
      revision: row.revision,
      history: row.history,
      archived: row.archived,
    },
  }))
}

export function citations(doc: Attachment, packet: Packet) {
  const fields: Partial<Record<Attachment["kind"], (keyof Packet)[]>> = {
    application: [
      "name",
      "industry",
      "coverage",
      "effectiveDate",
      "applicationUSD",
      "glUSD",
      "revenueUSD",
      "construction",
    ],
    schedule: ["scheduleUSD", "states"],
    loss: ["lossPeriod", "claimCount"],
    note: ["sender"],
  }
  return (fields[doc.kind] ?? [])
    .filter((field) => packet[field] !== null && packet[field] !== "")
    .map((field) => ({
      field,
      value: packet[field],
      locator:
        field === "states"
          ? doc.source.replace(/D(\d+):E/g, "B$1:B")
          : doc.kind === "note"
            ? "From header"
            : doc.source,
    }))
}
export type Receipt = { id: string; reason: string }
export function applyReceipt(
  sql: ReturnType<typeof database>,
  receipt: Receipt,
  reviewId: string,
  actor: Staff
) {
  return sql.query(
    "insert into tarnfield.mail_applied(mail_id,review_id,actor_id,reason) select $1,r.id,$3,$4 from tarnfield.reviews r where r.id=$2",
    [receipt.id, reviewId, actor.id, receipt.reason]
  )
}
export async function persist(
  files: File[],
  manualName: string,
  actor: Staff,
  queueFlow = false,
  receipt?: Receipt
) {
  const problem = checkSelection(files)
  if (problem) throw new IntakeFailure(problem)
  for (const file of files) await scanUpload(file)
  let packet: Packet
  try {
    packet = await readPacket(files)
  } catch {
    throw new IntakeFailure("Check the source documents and try again.")
  }
  const missingName = !packet.name
  if (missingName) packet.name = manualName.trim().slice(0, 160)
  if (!packet.name) throw new IntakeFailure("Provide an applicant name.")
  const reviewDate = easternDay()
  const { result } = assess(packet, reviewDate)
  const id = randomUUID(),
    reviewId = randomUUID()
  const documents = packet.attachments.map((doc, index) => {
    const documentId = randomUUID()
    return {
      doc,
      documentId,
      key: "intake/" + id + "/" + documentId,
      file: files[index],
    }
  })
  const sql = database()
  const [existing] = await sql.query(
    "select number from tarnfield.submissions where fingerprint=$1",
    [packet.fingerprint]
  )
  if (existing)
    throw new IntakeFailure("These documents are already in the shared inbox.")
  return withUploads(id, documents, async () => {
    const tx = database()
    const queries = [
      tx.query(
        `insert into tarnfield.submissions(id,applicant,broker,effective_date,reference,created_by,fingerprint)
 values ($1,$2,$3,$4,$5,$6,$7) returning number,received_at`,
        [
          id,
          packet.name,
          packet.sender || null,
          parseDate(packet.effectiveDate) || null,
          packet.reference || null,
          actor.id,
          packet.fingerprint,
        ]
      ),
      tx.query(
        `insert into tarnfield.reviews(id,submission_id,revision,guide_version,reviewed_on,packet,result)
 values($1,$2,1,(select version from tarnfield.guide_versions where version=$3 and rules=$4::jsonb),$5,$6,$7)`,
        [
          reviewId,
          id,
          guide.version,
          JSON.stringify(guide),
          reviewDate,
          JSON.stringify(packet),
          JSON.stringify(result),
        ]
      ),
    ]
    const docs: Record<string, string> = {}
    for (const { doc, key, documentId, file } of documents) {
      docs[doc.hash] = documentId
      queries.push(
        tx.query(
          `insert into tarnfield.documents(id,submission_id,kind,filename,object_key,sha256,byte_length)
 values ($1,$2,$3,$4,$5,$6,$7)`,
          [documentId, id, doc.kind, doc.filename, key, doc.hash, file.size]
        )
      )
      const facts = citations(doc, packet).filter(
        (f) => !missingName || f.field !== "name"
      )
      queries.push(
        tx.query(
          `insert into tarnfield.evidence(submission_id,review_id,document_id,field,value,locator)
 select $1,$2,$3,field,value,locator from jsonb_to_recordset($4::jsonb) as f(field text,value jsonb,locator text)`,
          [id, reviewId, documentId, JSON.stringify(facts)]
        )
      )
    }
    queries.push(
      tx.query(
        `insert into tarnfield.audit_events(review_id,actor_id,event,detail) values($1,$2,'intake_reviewed',$3)`,
        [
          reviewId,
          actor.id,
          JSON.stringify({
            actor: actor.name,
            role: actor.role,
            manualName: missingName,
            guide: guide.version,
            ruleIds: result.ruleIds,
            finding: result.finding,
            fileCount: documents.length,
            queueFlow,
          }),
        ]
      )
    )
    if (receipt) queries.push(applyReceipt(tx, receipt, reviewId, actor))
    const [insert] = await tx.transaction(queries)
    const row = insert[0]
    return {
      id: "IN-" + row.number,
      packet,
      receivedAt: new Date(row.received_at).toISOString(),
      remote: {
        docs,
        reviewId,
        result,
        reviewedOn: reviewDate,
        author: actor.name,
        revision: 1,
        history: [],
        archived: [],
      },
    }
  })
}

export async function withUploads<T>(
  id: string,
  documents: { key: string; file: File }[],
  commit: () => Promise<T>
) {
  const written: string[] = []
  let committing = false
  try {
    const uploads = await Promise.allSettled(
      documents.map(async ({ key, file }) => {
        const bytes = new Uint8Array(await file.arrayBuffer())
        await storage().send(
          new PutObjectCommand({
            Bucket: bucket,
            Key: key,
            Body: bytes,
            ContentType: "application/octet-stream",
          })
        )
        written.push(key)
      })
    )
    const failed = uploads.find((upload) => upload.status === "rejected")
    if (failed) throw failed.reason
    committing = true
    return await commit()
  } catch (error) {
    const code = (error as { code?: string }).code ?? ""
    // A timed-out commit can still have succeeded. Never remove its evidence on an uncertain outcome.
    if (
      !committing ||
      error instanceof IntakeFailure ||
      (/^[0-9A-Z]{5}$/.test(code) && !code.startsWith("08"))
    ) {
      const cleaned = await Promise.allSettled(
        written.map((Key) =>
          storage().send(new DeleteObjectCommand({ Bucket: bucket, Key }))
        )
      )
      if (cleaned.some((c) => c.status === "rejected"))
        console.error("Check unreferenced intake objects for", id)
    } else console.error("Verify intake commit for", id)
    if (code === "23505")
      throw new IntakeFailure(
        "Duplicate evidence or a newer review exists. Refresh the inbox."
      )
    throw error
  }
}
export async function download(documentId: string) {
  if (!/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/.test(documentId))
    return null
  const [doc] = await database().query(
    "select object_key,sha256 from tarnfield.documents where id=$1",
    [documentId]
  )
  if (!doc) return null
  return readObject(doc.object_key, doc.sha256)
}
export async function readObject(key: string, expected: string) {
  const object = await storage().send(
    new GetObjectCommand({ Bucket: bucket, Key: key })
  )
  const bytes = await object.Body?.transformToByteArray()
  if (!bytes || digest(bytes) !== expected)
    throw Error("Evidence integrity check failed")
  return bytes
}
