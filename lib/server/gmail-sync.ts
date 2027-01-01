import { createHash } from "node:crypto"
import { z } from "zod"
import { gmailAccess, gmailRequest, gmailSettings } from "./gmail-auth.ts"
import { database, IntakeFailure, type Staff } from "./workspace.ts"
import { receiveMail } from "./mail.ts"
import type { GmailSync } from "../mail.ts"
import { ScanFailure } from "./security.ts"

// Only inspect labelled mail from configured test senders, one page at a time.
// Gmail's read-only scope leaves labels, read state and originals unchanged.
export async function syncGmail(actor: Staff, input: unknown) {
  if (actor.role !== "assistant")
    throw new IntakeFailure("Only assistants can sync incoming mail.")
  if (!gmailSettings().brokers.length)
    throw new IntakeFailure("Add an approved test broker before syncing.")
  const parsed = z
    .strictObject({ page: z.string().max(512).optional() })
    .safeParse(input)
  if (!parsed.success) throw new IntakeFailure("Start a new Gmail sync.")
  const { access, linkId, account, brokers } = await gmailAccess()
  const query = new URLSearchParams({
    q:
      "in:inbox label:Tarnfield {" +
      brokers.map((b) => "from:" + b).join(" ") +
      "}",
    maxResults: "10",
  })
  if (parsed.data.page) query.set("pageToken", parsed.data.page)
  const list = await gmailRequest(access, "messages?" + query)
  const result: GmailSync = {
    received: 0,
    skipped: 0,
    existing: 0,
    next: list.nextPageToken,
  }
  for (const message of (list.messages ?? []).slice(0, 10)) {
    const id = message.id
    if (typeof id !== "string" || !/^[a-zA-Z0-9_-]{1,128}$/.test(id))
      throw new IntakeFailure("Check Gmail and refresh.")
    const key = createHash("sha256")
      .update(account + "\n" + id)
      .digest("hex")
    const existing = await database().query(
      "select 1 from tarnfield.mail_received where gmail_key=$1",
      [key]
    )
    if (existing.length) {
      result.existing++
      continue
    }
    const mail = await gmailRequest(access, "messages/" + id + "?format=raw")
    if (
      mail.id !== id ||
      typeof mail.raw !== "string" ||
      mail.raw.length > 31 * 1024 * 1024 ||
      !mail.labelIds?.includes("INBOX")
    ) {
      result.skipped++
      continue
    }
    const file = new File(
      [new Uint8Array(Buffer.from(mail.raw, "base64url"))],
      "gmail.eml"
    )
    try {
      await receiveMail(file, actor, { brokers, key, linkId })
      result.received++
    } catch (error) {
      if (error instanceof ScanFailure) throw error
      if (!(error instanceof IntakeFailure)) throw error
      result.skipped++
    }
  }
  return result
}
