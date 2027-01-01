import { securitySnapshot } from "./security.ts"
import { randomBytes, createHash } from "node:crypto"
import { z } from "zod"
import { staffRoles, type Directory } from "../access.ts"
import { database, IntakeFailure, type Staff } from "./workspace.ts"

const role = z.enum(Object.keys(staffRoles) as [string, ...string[]])
const reason = z
  .string()
  .trim()
  .min(1)
  .max(500)
  .regex(/^[^\0]*$/)
  .refine((v) => !/[a-f0-9]{64}/i.test(v))
const target = { id: z.uuid(), version: z.string().regex(/^\d{1,19}$/), reason }
const schema = z.union([
  z.strictObject({
    action: z.literal("create"),
    name: z
      .string()
      .trim()
      .min(2)
      .max(90)
      .regex(/^[^\p{Cc}]+$/u)
      .refine((v) => !/[a-f0-9]{64}/i.test(v)),
    role,
    reason,
  }),
  z.strictObject({ ...target, action: z.literal("role"), role }),
  z.strictObject({
    ...target,
    action: z.enum(["activate", "deactivate", "revoke"]),
  }),
])

export async function directory(): Promise<Directory> {
  const db = database()
  const [members, history] = await db.transaction(
    [
      db.query(`select s.id,s.name,s.active,s.role,a.staff_id is not null as administrator,
 (select count(*)::int from tarnfield.staff_sessions where staff_id=s.id and expires_at>now()) as sessions,
 coalesce((select max(id)::text from tarnfield.staff_history where target_id=s.id),'0') as version
 from tarnfield.staff s left join tarnfield.administrators a on a.staff_id=s.id
 order by s.active desc,lower(s.name),s.id`),
      db.query(`select h.id::text,h.action,a.name as actor,t.name as target,h.at,h.reason,h.previous_role as before,h.next_role as after
 from tarnfield.staff_history h join tarnfield.staff a on a.id=h.actor_id
 join tarnfield.staff t on t.id=h.target_id order by h.id desc limit 50`),
    ],
    { isolationLevel: "RepeatableRead", readOnly: true }
  )
  return { members, history, security: securitySnapshot() } as Directory
}

// Serialize updates for each target, including sign-in and revocation.
// The following statement sees the committed revision after waiting for a lock.
const grant = `with authorized as (
 select s.id from tarnfield.administrators a join tarnfield.staff s on s.id=a.staff_id
 where s.id=$1 and s.active and s.role='compliance' for share
)`
export async function manageStaff(input: unknown, actor: Staff) {
  const result = schema.safeParse(input)
  if (!result.success)
    throw new IntakeFailure(
      "Check the staff details. Include a reason of up to 500 characters and omit private keys."
    )
  const data = result.data,
    db = database()
  if (data.action === "create") {
    const key = randomBytes(32).toString("hex")
    const [, created] = await db.transaction([
      db.query("select pg_advisory_xact_lock(1748204)"),
      db.query(
        grant +
          `, added as (
 insert into tarnfield.staff(name,role,access_hash)
 select $2,$3,$4 from authorized where not exists(select from tarnfield.staff where lower(name)=lower($2))
 returning id,role)
 insert into tarnfield.staff_history(actor_id,target_id,action,next_role,reason)
 select $1,id,'create',role,$5 from added returning id`,
        [
          actor.id,
          data.name,
          data.role,
          createHash("sha256").update(key).digest("hex"),
          data.reason,
        ]
      ),
    ])
    if (!created.length)
      throw new IntakeFailure(
        "Account unavailable. Check your access and use a unique staff name."
      )
    return { key }
  }
  const [, saved] = await db.transaction([
    db.query("select id from tarnfield.staff where id=$1 for update", [
      data.id,
    ]),
    db.query(
      grant +
        `, target as (
 select s.id,s.role,s.active from tarnfield.staff s cross join authorized a
 where s.id=$2 and s.id<>a.id and not exists(select from tarnfield.administrators where staff_id=s.id)
 and $3=coalesce((select max(id)::text from tarnfield.staff_history where target_id=s.id),'0')
 ), changed as (
 update tarnfield.staff s set active=case when $4='activate' then true when $4='deactivate' then false else s.active end,
 role=coalesce($5::text,s.role) from target t where t.id=s.id
 and (($4='activate' and not t.active) or ($4='deactivate' and t.active)
 or ($4='role' and t.role<>$5 and t.active))
 returning s.id
 ), revoked as (
 delete from tarnfield.staff_sessions x using target t where $4='revoke' and x.staff_id=t.id returning x.staff_id
 )
 insert into tarnfield.staff_history(actor_id,target_id,action,previous_role,next_role,reason)
 select $1,t.id,$4,t.role,coalesce($5,t.role),$6 from target t
 where exists(select from changed) or exists(select from revoked) returning id`,
      [
        actor.id,
        data.id,
        data.version,
        data.action,
        data.action === "role" ? data.role : null,
        data.reason,
      ]
    ),
  ])
  if (!saved.length)
    throw new IntakeFailure(
      "No change saved. Refresh and check account status, sessions and permissions."
    )
  return { saved: true }
}
