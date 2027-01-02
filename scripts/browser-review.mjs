// Exercise the production UI against the disposable database and storage drivers.
// The web server serves GETs only. No session, decision or email can reach a live API.
import assert from "node:assert/strict"
import { readFile } from "node:fs/promises"
import { once } from "node:events"
import { createServer } from "node:http"
import { mock } from "node:test"
import { chromium } from "playwright-core"
import next from "next"
import { db, seed, staff, listInbox } from "../tests/helpers/inbox.mjs"

// Bind the in-memory drivers before importing any module that uses workspace.ts.
// Never allow a missing fixture binding to fall back to the local environment.
process.env.DATABASE_URL = "fixture.invalid"
process.env.AWS_ENDPOINT_URL_S3 = "https://fixture.invalid"
process.env.GMAIL_SEND_ENABLED = "0"
process.env.TARNFIELD_SUPERFLOW_AUTO = "0"
const { mailbox } = await import("../lib/server/mail.ts")
const { approveDraft } = await import("../lib/server/follow-up.ts")
const { loadBrokerState } = await import("../lib/server/broker-runs.ts")
const { loadAgentState } = await import("../lib/server/document-runs.ts")
const { loadBriefState } = await import("../lib/server/brief-runs.ts")

const now = Date.parse("2026-12-31T18:00:00Z")
const app = next({ dev: false, hostname: "127.0.0.1" })
const handle = app.getRequestHandler()
const server = createServer((req, res) =>
  req.method === "GET" ? handle(req, res) : res.writeHead(403).end()
)
let browser
try {
  mock.timers.enable({ apis: ["Date"], now })
  const [birch, cedar] = await seed(3, "example.org")
  mock.timers.reset()
  for (const migration of ["002_sessions", "004_mail", "005_gmail"]) {
    await db.exec(
      await readFile(
        new URL("../db/" + migration + ".sql", import.meta.url),
        "utf8"
      )
    )
  }
  await app.prepare()
  server.listen(0, "127.0.0.1")
  await once(server, "listening")
  const origin = "http://127.0.0.1:" + server.address().port
  browser = await chromium.launch({
    channel: process.env.BROWSER_CHANNEL || "chrome",
  })
  const errors = []
  let approvals = 0

  async function review(width, role) {
    const page = await browser.newPage({
      viewport: { width, height: width > 600 ? 950 : 820 },
      reducedMotion: "reduce",
      timezoneId: "Asia/Kolkata",
      serviceWorkers: "block",
    })
    await page.clock.setFixedTime(new Date(now))
    page.setDefaultTimeout(6000)
    page.on("pageerror", (e) => errors.push(e.message))
    const user = {
      ...staff,
      role,
      name: "Test " + role,
      owners: [],
      reviewers: [],
    }
    await page.route("**/*", async (route) => {
      const req = route.request()
      const url = new URL(req.url())
      const reply = (json) => route.fulfill({ json })
      if (url.origin === origin) {
        if (req.method() === "GET") return route.continue()
        const id = req.postData()
        switch (url.searchParams.get("op")) {
          case "session":
            // This instant falls on January 1 in the browser but December 31 in the inbox.
            return reply({
              staff: user,
              records: (await listInbox()).map((record) => ({
                ...record,
                receivedAt: "2027-01-01T01:00:00Z",
              })),
            })
          case "account":
            return reply({})
          case "superflow-status":
            return reply({
              configured: true,
              completed: 3,
              pending: false,
              failed: false,
            })
          case "superflow-history":
            return reply([])
          case "document-status":
            return reply(await loadAgentState(id, user))
          case "brief-status":
            return reply(await loadBriefState(id, user))
          case "broker-status":
            return reply(await loadBrokerState(id, user))
          case "broker-approve":
            approvals++
            assert.equal(role, "assistant")
            assert.deepEqual(req.postDataJSON(), birch)
            return reply(await approveDraft(birch, staff))
        }
      }
      errors.push(url.searchParams.get("op") || "unexpected request")
      return route.abort()
    })
    const button = (name) => page.getByRole("button", { name, exact: true })
    const text = (name) => page.getByText(name, { exact: true })
    const tab = (name) => page.getByRole("tab", { name, exact: true }).click()
    const fit = async (dialog) => {
      await dialog.waitFor()
      assert(
        await dialog.evaluate((el) => el.scrollWidth <= el.clientWidth + 1)
      )
    }
    await page.goto(origin)
    const assistantView = role === "assistant"
    const applicant = assistantView
      ? "Birchway Office Supply"
      : "Cedar Books LLC"
    const reference = assistantView ? "TF-1047" : "TF-1043"
    const table = page.getByRole("table", { name: "Insurance submissions" })
    const row = table.getByRole("row").filter({ hasText: applicant })
    await row.waitFor()
    assert((await row.innerText()).includes(reference))
    await row.getByText("Dec 31", { exact: true }).waitFor()
    const search = page.getByLabel("Search submissions")
    await page.keyboard.press("/")
    assert(await search.evaluate((el) => document.activeElement === el))
    await page.keyboard.type(reference)
    assert.equal(await table.getByRole("row").count(), 2)
    await search.press("Escape")
    assert.equal(await search.inputValue(), "")
    await row.getByRole("button", { name: /^Review / }).click()
    const sheet = page.getByRole("dialog")
    await fit(sheet)
    await sheet
      .getByText("Broker reference · " + reference, { exact: true })
      .waitFor()
    if (assistantView) {
      await button("Add corrected evidence").click()
      const correction = page.getByRole("dialog", {
        name: "Add corrected evidence",
      })
      await fit(correction)
      assert(await button("Preview correction").isDisabled())
      await correction.getByRole("button", { name: "Cancel" }).click()
      await correction.waitFor({ state: "hidden" })
      await tab("Agent")
      await tab("3 · Broker")
      await button("Review for approval").click()
      const dialog = page.getByRole("dialog", {
        name: "Approve broker correspondence?",
      })
      await fit(dialog)
      assert.equal(
        await dialog.locator("p").filter({ hasText: "Subject:" }).textContent(),
        "Subject: " + birch.subject + "\n\n" + birch.body
      )
      await button("Cancel").click()
      await dialog.waitFor({ state: "hidden" })
      assert.equal(approvals, 0)
      assert.deepEqual(await mailbox(), [])
      if (width === 320) {
        await button("Review for approval").click()
        await button("Approve exact text").click()
        await text("Approved · See Broker mail").waitFor()
        assert.equal(approvals, 1)
      }
    } else {
      assert.equal(await button("Add corrected evidence").count(), 0)
      const actions = page.getByRole("group", { name: "Underwriting actions" })
      await actions.waitFor()
      assert.equal(await page.getByLabel("Decision reason").count(), 0)
      for (const choice of ["Quote", "Decline", "Refer"]) {
        await actions.getByRole("button", { name: choice, exact: true }).click()
        const dialog = page.getByRole("dialog", {
          name: "Record decision · " + choice,
        })
        await fit(dialog)
        assert.match(await dialog.innerText(), /TF-1043/)
        assert.match(await dialog.innerText(), /\$10,000,000/)
        assert.match(await dialog.innerText(), /\$2,000,000/)
        assert(await button("Review decision").isDisabled())
        await page
          .getByLabel("Decision reason")
          .fill("Test only. Cancel before recording.")
        await button("Review decision").click()
        const confirm = page.getByRole("dialog", {
          name: "Confirm · " + choice,
        })
        await fit(confirm)
        await confirm.getByRole("button", { name: "Cancel" }).click()
        await confirm.waitFor({ state: "hidden" })
      }
    }
    await page.close()
    assert.deepEqual(errors, [])
    console.log("PASS", width, role)
  }
  for (const width of [1440, 375, 320]) {
    await review(width, "assistant")
    await review(width, "underwriter")
  }
  const records = await listInbox()
  assert.equal(approvals, 1)
  assert.equal(
    records.find((x) => x.remote.reviewId === birch.reviewId).remote.result
      .finding,
    "HOLD"
  )
  assert(records.every((x) => !x.remote.decision))
  const cedarCase = records.find((x) => x.remote.reviewId === cedar.reviewId)
  assert.equal(cedarCase.remote.result.finding, "STANDARD_REVIEW")
  assert.equal(cedarCase.packet.claimCount, 0)
  const mail = await mailbox()
  assert.equal(mail.length, 1)
  assert.equal(mail[0].status, "approved")
  assert.equal(mail[0].review, birch.reviewId)
  assert.equal(mail[0].text, "Subject: " + birch.subject + "\n\n" + birch.body)
  assert.equal(mail[0].eligible, false)
  console.log("PASS one isolated approval, no decision or email requests")
} finally {
  mock.timers.reset()
  await browser?.close()
  server.close()
  await app.close()
  await db.close()
}
