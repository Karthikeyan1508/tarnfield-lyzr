import {
  createHash,
  createHmac,
  randomBytes,
  createCipheriv,
  createDecipheriv,
  randomUUID,
} from "node:crypto"
import { database, IntakeFailure, type Staff } from "./workspace.ts"
import { mailAddress, type GmailStatus } from "../mail.ts"

const readScope = "https://www.googleapis.com/auth/gmail.readonly"
const sendScope = "https://www.googleapis.com/auth/gmail.send"
const digest = (s: string) => createHash("sha256").update(s).digest("hex")
function ensure(ok: unknown, message: string): asserts ok {
  if (!ok) throw new IntakeFailure(message)
}
function address(s = "") {
  const normalized = mailAddress(s)
  return normalized === s.toLowerCase() &&
    !/\.(example|invalid|test|localhost)$/.test(normalized)
    ? normalized
    : ""
}
function settings() {
  const e = process.env
  const account = address(e.GMAIL_MAILBOX)
  const brokers = (e.GMAIL_BROKERS ?? "")
    .split(",")
    .filter((b) => b.trim())
    .map((b) => address(b.trim()))
  const client = e.GMAIL_CLIENT_ID,
    secret = e.GMAIL_CLIENT_SECRET,
    key = e.GMAIL_TOKEN_KEY,
    origin = e.GMAIL_ORIGIN
  if (
    !client ||
    !secret ||
    !key ||
    !/^[0-9a-f]{64}$/i.test(key) ||
    !account ||
    brokers.includes("") ||
    brokers.includes(account) ||
    !origin ||
    !URL.canParse(origin)
  )
    return
  const url = new URL(origin)
  if (
    url.origin !== origin ||
    !(
      url.protocol === "https:" ||
      (url.protocol === "http:" &&
        ["localhost", "127.0.0.1"].includes(url.hostname))
    )
  )
    return
  return {
    account,
    brokers,
    client,
    secret,
    key: Buffer.from(key, "hex"),
    origin,
    redirect: origin + "/gmail/callback",
    enabled: brokers.length > 0 && e.GMAIL_SEND_ENABLED === "1",
  }
}
export function gmailSettings() {
  const cfg = settings()
  ensure(
    cfg,
    "Gmail setup is incomplete. Ask your administrator to check the server settings."
  )
  return cfg
}
type Config = ReturnType<typeof gmailSettings>
const binding = (cfg: Config) =>
  [cfg.origin, cfg.client, cfg.account].join("\n")
function seal(value: string, cfg: Config) {
  const iv = randomBytes(12)
  const cipher = createCipheriv("aes-256-gcm", cfg.key, iv)
  cipher.setAAD(Buffer.from(binding(cfg)))
  const data = Buffer.concat([cipher.update(value, "utf8"), cipher.final()])
  return Buffer.concat([iv, cipher.getAuthTag(), data]).toString("base64url")
}
function unseal(value: string, cfg: Config) {
  try {
    const bytes = Buffer.from(value, "base64url")
    const decipher = createDecipheriv(
      "aes-256-gcm",
      cfg.key,
      bytes.subarray(0, 12)
    )
    decipher.setAAD(Buffer.from(binding(cfg)))
    decipher.setAuthTag(bytes.subarray(12, 28))
    return Buffer.concat([
      decipher.update(bytes.subarray(28)),
      decipher.final(),
    ]).toString("utf8")
  } catch {
    throw new IntakeFailure(
      "Check the Gmail connection key or reconnect the mailbox."
    )
  }
}
export async function gmailStatus(): Promise<GmailStatus> {
  const cfg = settings()
  if (!cfg) return { state: "unconfigured", enabled: false, delivery: false }
  const [row] = await database().query(
    "select account,can_send from tarnfield.gmail_link where singleton"
  )
  const state = !row
    ? "disconnected"
    : row.account === cfg.account
      ? "connected"
      : "changed"
  return {
    state,
    enabled: cfg.enabled,
    senders: cfg.brokers.length,
    account: cfg.account,
    delivery: state === "connected" && cfg.enabled && row.can_send === true,
  }
}
function admin(actor: Staff) {
  ensure(
    actor.administrator && actor.role === "compliance",
    "Administrator access required."
  )
}
const verifier = (state: string, cfg: Config) =>
  createHmac("sha256", cfg.key)
    .update(binding(cfg) + "\n" + state)
    .digest("base64url")
export async function beginGmail(
  actor: Staff,
  session: string,
  origin: string
) {
  admin(actor)
  const cfg = gmailSettings()
  ensure(
    cfg.origin === origin,
    "Open Tarnfield at its configured Gmail origin."
  )
  const state = randomBytes(32).toString("base64url")
  const result = await database().query(
    "insert into tarnfield.gmail_consent(session_hash,state_hash,expires_at) select token_hash,$2,now()+interval '10 minutes' from tarnfield.staff_sessions where token_hash=$1 and staff_id=$3 and expires_at>now() on conflict(session_hash) do update set state_hash=excluded.state_hash,expires_at=excluded.expires_at returning session_hash",
    [digest(session), digest(state), actor.id]
  )
  ensure(result.length, "Sign in again to connect Gmail.")
  const params = new URLSearchParams({
    client_id: cfg.client,
    redirect_uri: cfg.redirect,
    response_type: "code",
    scope: cfg.enabled ? readScope + " " + sendScope : readScope,
    access_type: "offline",
    prompt: "consent",
    login_hint: cfg.account,
    state,
    code_challenge_method: "S256",
    code_challenge: createHash("sha256")
      .update(verifier(state, cfg))
      .digest("base64url"),
  })
  return { url: "https://accounts.google.com/o/oauth2/v2/auth?" + params }
}

const retry =
  "Google could not complete this request. Check the connection and reconnect if needed."
async function token(cfg: Config, grant: Record<string, string>) {
  const response = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    body: new URLSearchParams({
      client_id: cfg.client,
      client_secret: cfg.secret,
      ...grant,
    }),
    cache: "no-store",
    redirect: "error",
    signal: AbortSignal.timeout(15000),
  }).catch(() => null)
  ensure(response?.ok, retry)
  const data = await response.json().catch(() => null)
  ensure(typeof data?.access_token === "string" && data.access_token, retry)
  return data as {
    access_token: string
    refresh_token?: string
    scope?: string
  }
}
export async function gmailRequest(
  access: string,
  path: string,
  body?: { raw: string }
) {
  const response = await fetch(
    "https://gmail.googleapis.com/gmail/v1/users/me/" + path,
    {
      method: body ? "POST" : "GET",
      headers: {
        Authorization: "Bearer " + access,
        ...(body ? { "Content-Type": "application/json" } : {}),
      },
      body: body ? JSON.stringify(body) : undefined,
      cache: "no-store",
      redirect: "error",
      signal: AbortSignal.timeout(20000),
    }
  ).catch(() => null)
  ensure(response?.ok, retry)
  const data = await response.json().catch(() => null)
  ensure(data, retry)
  return data
}
async function verifyAccount(access: string, cfg: Config) {
  const profile = await gmailRequest(access, "profile")
  ensure(
    profile.emailAddress?.toLowerCase() === cfg.account,
    "Select the designated shared mailbox in Google."
  )
}
export async function finishGmail(
  actor: Staff,
  session: string,
  origin: string,
  input: unknown
) {
  admin(actor)
  const cfg = gmailSettings()
  const { code, state } = (input ?? {}) as Record<string, unknown>
  ensure(
    origin === cfg.origin &&
      typeof state === "string" &&
      typeof code === "string" &&
      code.length > 0,
    "Start the connection again from Broker mail."
  )
  const db = database()
  const used = await db.query(
    "delete from tarnfield.gmail_consent where session_hash=$1 and state_hash=$2 and expires_at>now() returning session_hash",
    [digest(session), digest(state)]
  )
  ensure(
    used.length,
    "This Gmail request expired or was already used. Start again."
  )
  const tokens = await token(cfg, {
    grant_type: "authorization_code",
    code,
    redirect_uri: cfg.redirect,
    code_verifier: verifier(state, cfg),
  })
  const scopes = tokens.scope?.split(" ") ?? []
  ensure(
    tokens.refresh_token &&
      scopes.includes(readScope) &&
      (!cfg.enabled || scopes.includes(sendScope)),
    "Grant the requested Gmail access for this test mailbox."
  )
  await verifyAccount(tokens.access_token, cfg)
  const saved = await db.query(
    "insert into tarnfield.gmail_link(id,account,encrypted_refresh,can_send,actor_id) select $1,$2,$3,$4,s.staff_id from tarnfield.staff_sessions s join tarnfield.administrators a on a.staff_id=s.staff_id where s.token_hash=$5 and s.staff_id=$6 and s.expires_at>now() on conflict(singleton) do update set id=excluded.id, account=excluded.account, encrypted_refresh=excluded.encrypted_refresh,can_send=excluded.can_send,actor_id=excluded.actor_id,connected_at=now() returning id",
    [
      randomUUID(),
      cfg.account,
      seal(tokens.refresh_token, cfg),
      cfg.enabled,
      digest(session),
      actor.id,
    ]
  )
  ensure(saved.length, "Your administrator session ended. Sign in again.")
  return { connected: true }
}
export async function gmailAccess(send = false) {
  const cfg = gmailSettings()
  const [link] = await database().query(
    "select id,encrypted_refresh,can_send from tarnfield.gmail_link where account=$1",
    [cfg.account]
  )
  ensure(link, "Connect the designated Gmail mailbox first.")
  ensure(
    !send || (cfg.enabled && link.can_send),
    "Gmail sending is disabled. Ask the administrator to check consent."
  )
  const data = await token(cfg, {
    grant_type: "refresh_token",
    refresh_token: unseal(link.encrypted_refresh, cfg),
  })
  await verifyAccount(data.access_token, cfg)
  return {
    access: data.access_token,
    linkId: link.id as string,
    account: cfg.account,
    brokers: cfg.brokers,
  }
}
export async function disconnectGmail(actor: Staff) {
  admin(actor)
  const db = database()
  const [, rows] = await db.transaction([
    db.query("delete from tarnfield.gmail_consent"),
    db.query(
      "delete from tarnfield.gmail_link where singleton returning encrypted_refresh"
    ),
  ])
  let revoked = false
  if (rows.length) {
    try {
      const secret = unseal(rows[0].encrypted_refresh, gmailSettings())
      const res = await fetch("https://oauth2.googleapis.com/revoke", {
        method: "POST",
        body: new URLSearchParams({ token: secret }),
        redirect: "error",
        signal: AbortSignal.timeout(15000),
      })
      revoked = res.ok
    } catch {
      /* The admin can remove access directly in Google if revocation failed. */
    }
  }
  return { revoked }
}

export function configuredBrokers() {
  return settings()?.brokers ?? []
}
