import { createHash, randomBytes } from "node:crypto"
import { database, type Staff, IntakeFailure } from "./workspace.ts"

const hash = (token: string) => createHash("sha256").update(token).digest("hex")
const valid = /^s1_[0-9a-f]{64}$/

export async function currentStaff(token: string): Promise<Staff | undefined> {
  if (!valid.test(token)) return
  const [staff] = await database().query(
    `select s.id,s.name,s.role,(s.role='compliance' and exists(select from tarnfield.administrators a where a.staff_id=s.id)) as administrator
 from tarnfield.staff_sessions x join tarnfield.staff s on s.id=x.staff_id
 where x.token_hash=$1 and x.expires_at>now() and s.active`,
    [hash(token)]
  )
  return staff as Staff | undefined
}

export async function startSession(
  staff: Staff,
  key: string,
  previous: string
) {
  const token = "s1_" + randomBytes(32).toString("hex")
  const db = database()
  const [, saved] = await db.transaction([
    db.query(
      "delete from tarnfield.staff_sessions where expires_at<=now() or token_hash=$1",
      [valid.test(previous) ? hash(previous) : null]
    ),
    db.query(
      `insert into tarnfield.staff_sessions(token_hash,staff_id)
 select $1,id from tarnfield.staff where id=$2 and active and role=$3 and access_hash=$4 for share returning staff_id`,
      [hash(token), staff.id, staff.role, hash(key)]
    ),
  ])
  if (!saved.length)
    throw new IntakeFailure("Staff access changed. Sign in again.")
  return token
}
export async function endSession(token: string) {
  if (valid.test(token))
    await database().query(
      "delete from tarnfield.staff_sessions where token_hash=$1",
      [hash(token)]
    )
}

export async function sessionInfo(
  token: string,
  staff: Staff,
  closeOthers = false
) {
  const digest = hash(token)
  const db = database()
  if (closeOthers)
    await db.query(
      `delete from tarnfield.staff_sessions where staff_id=$1 and token_hash<>$2
 and exists(select from tarnfield.staff_sessions where token_hash=$2 and staff_id=$1 and expires_at>now())`,
      [staff.id, digest]
    )
  const [info] = await db.query(
    `select issued_at as issued,expires_at as expires,
 (select count(*)::int from tarnfield.staff_sessions where staff_id=$1 and token_hash<>$2 and expires_at>now()) as others
 from tarnfield.staff_sessions where token_hash=$2 and staff_id=$1 and expires_at>now()`,
    [staff.id, digest]
  )
  if (!info) throw new IntakeFailure("Sign in again to view sessions.")
  return info
}
