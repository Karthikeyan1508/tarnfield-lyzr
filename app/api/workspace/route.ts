import {
  beginGmail,
  finishGmail,
  gmailStatus,
  disconnectGmail,
} from "@/lib/server/gmail-auth"
import { syncGmail } from "@/lib/server/gmail-sync"
import { rejectedLogin, retryAfter, ScanFailure } from "@/lib/server/security"
import { directory, manageStaff } from "@/lib/server/staff-admin"
import {
  currentStaff,
  startSession,
  endSession,
  sessionInfo,
} from "@/lib/server/sessions"
import { caseReport, submissionCSV, decisionCSV } from "@/lib/server/reports"
import { after, NextRequest, NextResponse } from "next/server"
import { touch } from "@/lib/server/worker-signal"
import { caseOwners, saveOwner } from "@/lib/server/ownership"
import { operations } from "@/lib/server/operations"
import { workflowMonitor } from "@/lib/server/workflow-monitor"
import {
  type Staff,
  mode,
  authenticate,
  listInbox,
  persist,
  download,
  IntakeFailure,
} from "@/lib/server/workspace"

import {
  automationEnabled,
  processQueue,
  flowHistory,
  flowStatus,
  startFlow,
} from "@/lib/server/superflow-runs"
import { loadAgentState, startRead } from "@/lib/server/document-runs"

import { loadBriefState, startBrief } from "@/lib/server/brief-runs"
import { loadBrokerState, startBroker } from "@/lib/server/broker-runs"

import { isUnderwriter } from "@/lib/decisions"
import { referralReviewers, saveReferral } from "@/lib/server/referrals"
import { recordDecision } from "@/lib/server/decision"
import { approveDraft, correctEvidence } from "@/lib/server/follow-up"

import {
  sendGmail,
  readMailText,
  inspectMail,
  mailSource,
  mailbox,
  receiveMail,
  processMail,
  dispatch,
} from "@/lib/server/mail"
export const runtime = "nodejs"
export const maxDuration = 240

function schedule(staff: Staff, reviewId?: string) {
  if (staff.role !== "assistant" || !automationEnabled()) return
  if (process.env.TARNFIELD_EXTERNAL_WORKER === "1") return
  after(async () => {
    try {
      if (
        process.env.TARNFIELD_LOCAL_WORKER &&
        (!reviewId || (await touch("wake")))
      )
        return
      await processQueue(staff, reviewId)
    } catch {
      console.error(
        "Could not check the SuperFlow queue. Reopen the shared inbox."
      )
    }
  })
}
const cookie = "tarnfield_access"
const headers = { "Cache-Control": "private, no-store" }
function json(data: unknown, status = 200) {
  return NextResponse.json(data, { status, headers })
}
export async function POST(req: NextRequest) {
  const op = req.nextUrl.searchParams.get("op")
  const origin = req.headers.get("origin")
  if (
    req.headers.get("x-tarnfield") !== "workspace" ||
    (origin &&
      (!URL.canParse(origin) ||
        new URL(origin).host !== req.headers.get("host")))
  )
    return json({ error: "Forbidden" }, 403)
  if (mode() === "demo" && op === "session") return json({ demo: true })
  if (mode() !== "connected")
    return json({ error: "Workspace configuration is incomplete." }, 503)
  try {
    const previous = req.cookies.get(cookie)?.value ?? ""
    if (op === "logout") {
      await endSession(previous)
      const res = json({ ok: true })
      res.cookies.delete(cookie)
      return res
    }
    const length = Number(req.headers.get("content-length"))
    if (
      !Number.isSafeInteger(length) ||
      length < 0 ||
      length >
        (op === "mail-inspect" || op === "mail-receive"
          ? 23 * 1024 * 1024
          : op === "gmail-finish" ||
              op === "gmail-sync" ||
              op === "mail-preview" ||
              op === "mail-save"
            ? 8192
            : op === "import"
              ? 16 * 1024 * 1024
              : op === "correction-preview" || op === "correction-save"
                ? 6 * 1024 * 1024
                : op === "staff-change" ||
                    op === "case-assign" ||
                    op === "broker-approve" ||
                    op === "decision" ||
                    op === "referral"
                  ? 16384
                  : 1024)
    )
      return json({ error: "Invalid request size." }, 413)
    const limited = (seconds: number) =>
      NextResponse.json(
        { error: "Too many requests. Try again in " + seconds + " seconds." },
        { status: 429, headers: { ...headers, "Retry-After": String(seconds) } }
      )
    if (op === "login") {
      const wait = retryAfter(op)
      if (wait) return limited(wait)
      if (!length) return json({ error: "Include a staff access key." }, 400)
    }
    const key = op === "login" ? (await req.text()).trim() : ""
    const staff =
      op === "login" ? await authenticate(key) : await currentStaff(previous)
    if (!staff && op === "login") rejectedLogin()
    if (!staff) return json({ error: "Sign in with an active staff key." }, 401)
    if (op !== "login") {
      const wait = retryAfter(op, staff.id)
      if (wait) return limited(wait)
    }
    const expected = req.headers.get("x-tarnfield-staff")
    if (expected && expected !== staff.id)
      return json(
        { error: "The signed-in account changed. Refresh the inbox." },
        401
      )
    if (op === "login" || op === "session") {
      const [records, reviewers, owners] = await Promise.all([
        listInbox(),
        isUnderwriter(staff.role) ? referralReviewers() : [],
        staff.role === "compliance" ? [] : caseOwners(),
      ])
      schedule(staff)
      const res = json({ staff: { ...staff, reviewers, owners }, records })
      if (op === "login")
        res.cookies.set(cookie, await startSession(staff, key, previous), {
          httpOnly: true,
          sameSite: "strict",
          secure:
            req.nextUrl.protocol === "https:" ||
            req.headers.get("x-forwarded-proto") === "https",
          path: "/",
          maxAge: 28800,
        })
      return res
    }
    if (op === "account" || op === "end-others")
      return json(await sessionInfo(previous, staff, op === "end-others"))
    if (op === "staff-list" || op === "staff-change") {
      if (!staff.administrator)
        return json({ error: "Administrator access required." }, 403)
      if (op === "staff-list") return json(await directory())
      return json(await manageStaff(await req.json().catch(() => null), staff))
    }

    if (op?.startsWith("gmail-")) {
      if (op === "gmail-read")
        return json(
          await readMailText((await req.json().catch(() => null))?.id)
        )
      if (op === "gmail-status") return json(await gmailStatus())
      if (!origin) return json({ error: "Use the Tarnfield application." }, 403)
      if (op === "gmail-sync") {
        if (staff.role !== "assistant")
          return json({ error: "Assistant access required." }, 403)
        return json(await syncGmail(staff, await req.json().catch(() => null)))
      }
      if (op === "gmail-send") {
        if (staff.role === "compliance")
          return json({ error: "Read-only access." }, 403)
        return json(
          await sendGmail(await req.json().catch(() => null), staff),
          201
        )
      }
      if (!staff.administrator || staff.role !== "compliance")
        return json({ error: "Administrator access required." }, 403)
      if (op === "gmail-start")
        return json(await beginGmail(staff, previous, origin))
      if (op === "gmail-finish")
        return json(
          await finishGmail(
            staff,
            previous,
            origin,
            await req.json().catch(() => null)
          )
        )
      if (op === "gmail-disconnect") return json(await disconnectGmail(staff))
      return json({ error: "Unknown Gmail action." }, 400)
    }
    if (op === "mail-list") return json(await mailbox())
    if (op === "mail-dispatch") {
      if (staff.role === "compliance")
        return json({ error: "Read-only access." }, 403)
      return json(
        await dispatch(await req.json().catch(() => null), staff),
        201
      )
    }
    if (op === "mail-source")
      return new Response(new Uint8Array(await mailSource(await req.text())), {
        headers: {
          ...headers,
          "Content-Type": "application/octet-stream",
          "Content-Disposition": "attachment",
          "X-Content-Type-Options": "nosniff",
        },
      })
    if (
      op === "mail-inspect" ||
      op === "mail-receive" ||
      op === "mail-preview" ||
      op === "mail-save"
    ) {
      if (staff.role !== "assistant")
        return json({ error: "Only assistants can process broker mail." }, 403)
      if (op === "mail-inspect" || op === "mail-receive") {
        const form = length ? await req.formData().catch(() => null) : null
        const file = form?.get("file")
        if (!(file instanceof File) || form?.getAll("file").length !== 1)
          throw new IntakeFailure("Choose one synthetic email.")
        if (op === "mail-inspect") return json(await inspectMail(file))
        return json(await receiveMail(file, staff), 201)
      }
      const save = op === "mail-save"
      const result = await processMail(
        await req.json().catch(() => null),
        staff,
        save,
        save && automationEnabled()
      )
      if (save && "remote" in result && result.remote)
        schedule(staff, result.remote.reviewId)
      return json(result, save ? 201 : 200)
    }
    if (op === "case-report")
      return json(
        await caseReport((await req.json().catch(() => null))?.reviewId)
      )
    if (op === "submissions-csv" || op === "decisions-csv") {
      const body =
        op === "submissions-csv"
          ? await submissionCSV(
              req.nextUrl.searchParams.get("filter") ?? "all",
              staff.id
            )
          : await decisionCSV()
      return new NextResponse(body, {
        headers: {
          ...headers,
          "Content-Type": "text/csv; charset=utf-8",
          "Content-Disposition":
            'attachment; filename="tarnfield-' + op.split("-")[0] + '.csv"',
          "X-Content-Type-Options": "nosniff",
        },
      })
    }
    if (op === "case-assign") {
      if (staff.role === "compliance")
        return json({ error: "Read-only access." }, 403)
      return json(
        await saveOwner(await req.json().catch(() => null), staff),
        201
      )
    }
    if (op === "operations") {
      const params = req.nextUrl.searchParams
      return json(
        await operations(
          params.get("filter") ?? "all",
          Number(params.get("page") ?? 0),
          staff.id
        )
      )
    }
    if (op === "workflow-monitor") return json(await workflowMonitor())
    if (op === "workflow-case") {
      const id = await req.text()
      if (!/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/.test(id))
        throw new IntakeFailure("Invalid submission reference.")
      const [record] = await listInbox(id)
      if (!record) throw new IntakeFailure("Submission unavailable.")
      return json(record)
    }
    if (op === "superflow-history")
      return json(await flowHistory(await req.text()))
    if (
      op === "superflow-status" ||
      op === "superflow-run" ||
      op === "superflow-recover"
    ) {
      if (staff.role !== "assistant")
        return json({ error: "Only assistants can use SuperFlow." }, 403)
      const id = await req.text()
      return json(
        op === "superflow-status"
          ? await flowStatus(id, staff)
          : await startFlow(
              id,
              staff,
              fetch,
              op === "superflow-recover" ? "recovery" : "manual"
            )
      )
    }
    if (op === "document-status")
      return json(await loadAgentState(await req.text(), staff))
    if (op === "document-read") {
      if (staff.role !== "assistant")
        return json(
          { error: "An assistant must start the document read." },
          403
        )
      return json(await startRead(await req.text(), staff))
    }
    if (op === "brief-status")
      return json(await loadBriefState(await req.text(), staff))
    if (op === "brief-create") {
      if (staff.role !== "assistant")
        return json({ error: "An assistant must prepare the brief." }, 403)
      return json(await startBrief(await req.text(), staff))
    }
    if (op === "broker-status")
      return json(await loadBrokerState(await req.text(), staff))
    if (op === "broker-draft") {
      if (staff.role !== "assistant")
        return json({ error: "An assistant must start the broker check." }, 403)
      return json(await startBroker(await req.text(), staff))
    }
    if (op === "referral") {
      if (!isUnderwriter(staff.role))
        return json(
          { error: "Only underwriting staff can manage referrals." },
          403
        )
      return json(
        await saveReferral(await req.json().catch(() => null), staff),
        201
      )
    }
    if (op === "decision") {
      if (!isUnderwriter(staff.role))
        return json(
          { error: "Only underwriting staff can record decisions." },
          403
        )
      return json(
        await recordDecision(await req.json().catch(() => null), staff),
        201
      )
    }
    if (op === "broker-approve") {
      if (staff.role === "compliance")
        return json({ error: "Read-only access." }, 403)
      return json(
        await approveDraft(await req.json().catch(() => null), staff),
        201
      )
    }
    if (op === "correction-preview" || op === "correction-save") {
      if (staff.role !== "assistant")
        return json({ error: "Only assistants can verify corrections." }, 403)
      const form = await req.formData().catch(() => null)
      if (!form || !length)
        return json({ error: "Choose a correction file." }, 400)
      const save = op === "correction-save"
      const result = await correctEvidence(
        form,
        staff,
        save,
        save && automationEnabled()
      )
      if (
        save &&
        "remote" in result &&
        result.remote &&
        !result.remote.decision
      )
        schedule(staff, result.remote.reviewId)
      return json(result, save ? 201 : 200)
    }
    if (op === "download") {
      const bytes = await download(await req.text())
      if (!bytes) return json({ error: "Document unavailable." }, 404)
      return new Response(new Uint8Array(bytes), {
        headers: {
          ...headers,
          "Content-Disposition": "attachment",
          "Content-Type": "application/octet-stream",
          "X-Content-Type-Options": "nosniff",
        },
      })
    }
    if (op === "import") {
      if (staff.role !== "assistant")
        return json({ error: "Only assistants can add submissions." }, 403)
      if (!length) return json({ error: "Missing file size." }, 411)
      const form = await req.formData()
      const files = form
        .getAll("files")
        .filter((f): f is File => typeof f !== "string")
      const record = await persist(
        files,
        String(form.get("name") ?? ""),
        staff,
        automationEnabled()
      )
      schedule(staff, record.remote.reviewId)
      return json(record, 201)
    }
    return json({ error: "Unsupported action." }, 400)
  } catch (error) {
    if (error instanceof IntakeFailure || error instanceof ScanFailure)
      return json({ error: error.message }, 422)
    const e = error as {
      name?: string
      code?: string
      $metadata?: { httpStatusCode: number }
    }
    console.error(
      "Workspace operation failed",
      op,
      e.name,
      e.code,
      e.$metadata?.httpStatusCode
    )
    return json(
      { error: "Workspace request failed. Refresh the inbox before retrying." },
      503
    )
  }
}
