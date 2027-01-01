// Run against a local production build and the labelled synthetic Neon cases.
// No persisted browser profile, storage state, trace or arbitrary target URL.
import assert from "node:assert/strict"
import { createServer } from "node:http"
import { once } from "node:events"
import { join } from "node:path"
import { chromium } from "playwright-core"
import next from "next"
import nextEnv from "@next/env"

const operations = new Set([
  "login",
  "session",
  "logout",
  "staff-list",
  "account",
  "gmail-status",
  "mail-list",
  "mail-inspect",
  "superflow-status",
  "superflow-history",
  "operations",
  "case-report",
  "submissions-csv",
  "decisions-csv",
  "workflow-monitor",
  "workflow-case",
  "document-status",
  "brief-status",
  "broker-status",
])
let step = "start"
const problems = []
const fixtures = new Map()
const channel = process.env.BROWSER_CHANNEL || "chrome"
assert(["chrome", "msedge"].includes(channel))
const browser = await chromium.launch({ channel, headless: true })
process.env.TARNFIELD_SUPERFLOW_AUTO = "0"
nextEnv.loadEnvConfig(process.cwd(), false, { info() {}, error() {} })
const app = next({ dev: false, hostname: "127.0.0.1" })
const handle = app.getRequestHandler()
const server = createServer((req, res) => {
  const url = new URL(req.url, "http://127.0.0.1")
  if (
    req.method !== "GET" &&
    !(
      req.method === "POST" &&
      url.pathname === "/api/workspace" &&
      operations.has(url.searchParams.get("op"))
    )
  ) {
    problems.push("unexpected write")
    res.writeHead(403).end()
    return
  }
  return handle(req, res)
})
try {
  assert(process.env.TARNFIELD_STAFF_KEY)
  await app.prepare()
  assert.equal(process.env.TARNFIELD_SUPERFLOW_AUTO, "0")
  server.listen(0, "127.0.0.1")
  await once(server, "listening")
  const origin = "http://127.0.0.1:" + server.address().port
  const context = await browser.newContext({
    reducedMotion: "reduce",
    serviceWorkers: "block",
  })
  const page = await context.newPage()
  page.setDefaultTimeout(22000)
  page.on("pageerror", () => problems.push("browser error"))
  await context.route("**/*", (route) => {
    const url = new URL(route.request().url())
    if (url.origin !== origin) return route.abort()
    const stub = fixtures.get(url.searchParams.get("op"))
    return stub ? stub(route) : route.continue()
  })
  const tab = (name) => page.getByRole("tab", { name, exact: true })
  const text = (name) => page.getByText(name, { exact: true })
  const shot = async (name) => {
    await page.evaluate(() => document.fonts.ready)
    if (process.env.TARNFIELD_SHOTS)
      await page.screenshot({
        path: join(process.env.TARNFIELD_SHOTS, name + ".png"),
        animations: "disabled",
      })
    const overflow = await page
      .getByRole("dialog")
      .evaluate((el) =>
        [el, ...el.querySelectorAll('[role="tabpanel"],[role="tablist"]')]
          .filter((x) => x.clientWidth && x.scrollWidth > x.clientWidth + 1)
          .map((x) => [x.getAttribute("role"), x.scrollWidth - x.clientWidth])
      )
    if (overflow.length)
      problems.push(name + " overflow " + JSON.stringify(overflow))
  }
  const accountButton = () => page.getByRole("button", { name: /^Switch view/ })
  const menuItem = (name) => page.getByRole("menuitem", { name, exact: true })
  async function logout() {
    await accountButton().click()
    await menuItem("Sign out").click()
    await page.getByLabel("Staff access key").waitFor()
  }
  await page.goto(origin)
  if (process.env.TARNFIELD_ADMIN_KEY) {
    step = "administrator sign-in"
    await page
      .getByLabel("Staff access key")
      .fill(process.env.TARNFIELD_ADMIN_KEY)
    await page.getByRole("button", { name: "Open shared inbox" }).click()
    await accountButton().waitFor()
    const cookies = await context.cookies()
    assert.ok(
      cookies.some(
        (c) =>
          c.name === "tarnfield_access" &&
          c.value.startsWith("s1_") &&
          c.httpOnly &&
          c.sameSite === "Strict"
      )
    )
    for (const width of [1440, 375, 320]) {
      await page.setViewportSize({ width, height: width === 1440 ? 960 : 850 })
      step = "staff directory " + width
      await accountButton().click()
      await menuItem("Staff administration").click()
      const dialog = page.getByRole("dialog")
      await dialog.getByRole("button", { name: "Add staff" }).waitFor()
      await shot("staff-" + width)
      await dialog.getByRole("tab", { name: "Access history" }).click()
      await dialog.getByText("Most recent 50 staff changes").waitFor()
      await dialog.getByText("Security activity").waitFor()
      await shot("security-" + width)
      await dialog.getByRole("tab", { name: "Staff", exact: true }).click()
      await dialog.getByRole("button", { name: "Add staff" }).click()
      const create = dialog.getByRole("button", {
        name: "Create account",
        exact: true,
      })
      assert.ok(await create.isDisabled())
      await dialog.getByLabel("Staff name").fill("Synthetic test only")
      await dialog
        .getByLabel("Reason for change")
        .fill("Preview account controls without saving.")
      assert.ok(await create.isEnabled())
      await shot("staff-create-" + width)
      await dialog.getByRole("button", { name: "Cancel" }).click()
      await dialog
        .getByRole("button", { name: /^Manage / })
        .first()
        .click()
      await menuItem("Change role").click()
      assert.ok(
        await dialog.getByRole("button", { name: "Change role" }).isDisabled()
      )
      await dialog.getByRole("button", { name: "Cancel" }).click()
      await dialog.getByRole("button", { name: "Add staff" }).waitFor()
      await page.keyboard.press("Escape")
      await dialog.waitFor({ state: "hidden" })
      console.log(
        "PASS staff directory, history, create and edit previews",
        width
      )
    }
    step = "administrator read-only review"
    await page.setViewportSize({ width: 1440, height: 960 })
    await accountButton().click()
    await page
      .getByRole("menuitemradio", { name: /^Senior underwriter/ })
      .click()
    await tab("Open").click()
    for (const title of ["Birchway Office Supply", "Cedar Books LLC"]) {
      step = "read-only " + title
      await text(title).first().click()
      const dialog = page.getByRole("dialog")
      await dialog.getByText("Case owner").waitFor()
      assert.equal(
        await dialog
          .getByRole("button", {
            name: /Assign case|Record decision|Add corrected evidence/,
          })
          .count(),
        0
      )
      await page.keyboard.press("Escape")
      await dialog.waitFor({ state: "hidden" })
    }
    step = "administrator logout"
    await logout()
    console.log("PASS administrator view switch and both read-only reviews")
  }

  step = "assistant login"
  await page.clock.install()
  await page.goto(origin)
  await page
    .getByLabel("Staff access key")
    .fill(process.env.TARNFIELD_STAFF_KEY)
  await page.getByRole("button", { name: "Open shared inbox" }).click()
  await accountButton().click()
  assert.equal(await menuItem("Staff administration").count(), 0)
  await menuItem("Account and sessions").click()
  await text("Other active sessions").waitFor()
  await shot("sessions")
  await page.keyboard.press("Escape")
  await page.getByRole("dialog").waitFor({ state: "hidden" })
  // Monitor reads come from the shared inbox. Simulate a dropped refresh
  // in the isolated browser only and verify the last snapshot survives.
  async function navigate(label, width) {
    if (width >= 1024) return tab(label).click()
    await page.getByRole("button", { name: /^Queue ·/ }).click()
    await page
      .getByRole("menuitemradio", { name: new RegExp("^" + label) })
      .click()
  }
  for (const width of [1440, 375, 320]) {
    await page.setViewportSize({ width, height: width > 600 ? 960 : 850 })
    step = "Broker mail " + width
    await navigate("Broker mail", width)
    for (const label of ["Outgoing", "History", "Received"])
      await tab(label).click()
    for (const [key, expected] of [
      ["birchway", "IN-1 · Birchway Office Supply"],
      ["cedar", "IN-2 · Cedar Books LLC"],
    ]) {
      step = key + " email inspection " + width
      await page
        .getByRole("button", { name: "Import email", exact: true })
        .click()
      const modal = page.getByRole("dialog")
      const inspect = modal.getByRole("button", { name: "Inspect email" })
      assert.ok(await inspect.isDisabled())
      await modal
        .getByLabel("Email file")
        .setInputFiles("public/demo/mail/" + key + ".eml")
      await inspect.click()
      await modal.getByText(expected, { exact: true }).waitFor()
      await modal.getByRole("button", { name: "Import message" }).waitFor()
      await shot("mail-" + key + "-" + width)
      await page.keyboard.press("Escape")
      await modal.waitFor({ state: "hidden" })
    }
    console.log("PASS synthetic broker email inspection", width)
    for (const label of ["My cases", "Notifications"]) {
      step = label + " " + width
      await navigate(label, width)
      await page.getByRole("heading", { name: label, exact: true }).waitFor()
      await page.getByRole("heading", { name: /^Submissions \(/ }).waitFor()
      assert.ok(
        await page.evaluate(
          () => document.documentElement.scrollWidth <= innerWidth
        )
      )
    }
    step = "operations overview " + width
    await navigate("Operations", width)
    const table = page.getByRole("table", { name: "Operations submissions" })
    const review = (n) =>
      page.getByRole("button", { name: new RegExp("^Review IN-" + n + " ") })
    await table.waitFor()
    await review(1).waitFor()
    if (width === 1440) {
      for (const [label, patterns] of [
        [
          "Cases · All submissions",
          ["Birchway Office Supply", "Cedar Books LLC"],
        ],
        [
          "Decision history · All cases",
          ["referral_assigned", "referral_resolved"],
        ],
      ]) {
        step = "CSV " + label
        await page.getByRole("button", { name: "Export CSV" }).click()
        const pending = page.waitForEvent("download")
        await page.getByRole("menuitem", { name: label }).click()
        const download = await pending
        const stream = await download.createReadStream()
        let body = ""
        for await (const chunk of stream) body += chunk
        for (const match of patterns) assert.ok(body.includes(match))
        await download.delete()
      }
      console.log("PASS filtered submissions and decision history downloads")
    }
    await review(2).waitFor()
    await page.evaluate(() => document.fonts.ready)
    const screenshot = async (suffix) => {
      if (process.env.TARNFIELD_SHOTS)
        await page.screenshot({
          path: join(
            process.env.TARNFIELD_SHOTS,
            "operations-" + width + suffix + ".png"
          ),
          fullPage: true,
          animations: "disabled",
        })
    }
    await screenshot("")
    assert.equal(
      await table.evaluate(
        (t) =>
          t.scrollWidth > t.parentElement.clientWidth + 1 ||
          document.documentElement.scrollWidth > innerWidth + 1
      ),
      false
    )
    assert.equal(
      (await page
        .locator('[data-slot="chart"] svg.recharts-surface')
        .count()) >= 1,
      true
    )
    if (width === 1440) {
      step = "operations chart and refresh"
      await page.getByRole("button", { name: /^Metric ·/ }).click()
      await page.getByRole("menuitemradio", { name: "Turnaround" }).click()
      await page.getByRole("button", { name: "Metric · Turnaround" }).waitFor()
      await page.getByRole("button", { name: /^Period ·/ }).click()
      await page.getByRole("menuitemradio", { name: "30 days" }).click()
      await page.getByRole("button", { name: "Period · 30 days" }).waitFor()
      fixtures.set("operations", (route) =>
        route.fulfill({ status: 503, json: { error: "Offline" } })
      )
      const refresh = page.getByRole("button", { name: "Refresh", exact: true })
      await refresh.click()
      await text("Operations could not be refreshed.").waitFor()
      assert(await review(1).isDisabled())
      fixtures.delete("operations")
      await refresh.click()
      await review(1).waitFor()
      await text("Operations could not be refreshed.").waitFor({
        state: "hidden",
      })
      await page.keyboard.press("d")
      await screenshot("-theme")
      await page.keyboard.press("d")
    }
    for (const [id, label] of [
      [1, "Awaiting evidence"],
      [2, "Ready for review"],
    ]) {
      step = "operations " + label + " " + width
      await page
        .getByRole("button", { name: new RegExp("^" + label + " ") })
        .click()
      await page
        .getByRole("button", { name: "Case group · " + label })
        .waitFor()
      await review(id).waitFor()
      assert.equal(await review(3 - id).count(), 0)
      await review(id).click()
      const sheet = page.getByRole("dialog")
      await sheet
        .getByText(id === 1 ? "Birchway Office Supply" : "Cedar Books LLC", {
          exact: true,
        })
        .first()
        .waitFor()
      assert.equal(await tab("Review").getAttribute("aria-selected"), "true")
      step = "report " + id + " " + width
      const href = await page
        .getByText("View report", { exact: true })
        .getAttribute("href")
      assert.match(href, /^\/report#[0-9a-f-]+$/)
      step = "report content " + id + " " + width
      const popup = context.waitForEvent("page")
      await page.getByText("View report", { exact: true }).click()
      const report = await popup
      report.setDefaultTimeout(20000)
      report.on("pageerror", () => problems.push("report page error"))
      await report.setViewportSize({ width, height: 850 })
      await report.waitForURL(origin + href)
      await report
        .getByRole("heading", {
          name: id === 1 ? "Birchway Office Supply" : "Cedar Books LLC",
        })
        .waitFor()
      await report.getByText("Current evidence", { exact: true }).waitFor()
      assert.ok(
        await report.evaluate(
          () => document.documentElement.scrollWidth <= innerWidth
        )
      )
      if (width === 1440 && process.env.TARNFIELD_SHOTS) {
        await report.emulateMedia({ media: "print" })
        await report.evaluate(() => document.fonts.ready)
        await report.pdf({
          path: join(process.env.TARNFIELD_SHOTS, "case-" + id + ".pdf"),
          format: "Letter",
          margin: {
            top: "0.55in",
            bottom: "0.55in",
            left: "0.6in",
            right: "0.6in",
          },
        })
      }
      await report.close()
      step = "assignment preview " + id + " " + width
      await page
        .getByRole("button", { name: "Assign case", exact: true })
        .click()
      const save = page.getByRole("button", { name: "Save assignment" })
      assert.ok(await save.isDisabled())
      await page.getByText("Choose underwriting staff", { exact: true }).click()
      await page.getByRole("menuitemradio").first().click()
      assert.ok(await save.isDisabled())
      await page
        .getByLabel("Assignment reason")
        .fill("Check the submitted evidence before review.")
      assert.ok(await save.isEnabled())
      await page.getByRole("menuitemradio").first().waitFor({ state: "hidden" })
      if (process.env.TARNFIELD_SHOTS)
        await page.screenshot({
          animations: "disabled",
          path: join(
            process.env.TARNFIELD_SHOTS,
            "assignment-" + id + "-" + width + ".png"
          ),
        })
      await page.getByRole("button", { name: "Cancel", exact: true }).click()
      await save.waitFor({ state: "hidden" })
      await page.keyboard.press("Escape")
      await sheet.waitFor({ state: "hidden" })
    }
    step = "operations referral history " + width
    await page.getByRole("button", { name: /^Referral history/ }).click()
    await review(3).waitFor()
    await review(4).waitFor()
    await table
      .getByText("Quote recorded", { exact: true })
      .first()
      .waitFor({ state: "attached" })
    await table
      .getByText("Declined", { exact: true })
      .first()
      .waitFor({ state: "attached" })
    await page.getByRole("button", { name: /^Case group ·/ }).click()
    await page.getByRole("menuitemradio", { name: "All submissions" }).click()
    await review(1).waitFor()
    await navigate("Open", width)
    console.log(
      "PASS operations",
      width,
      "both originals, referral outcomes, filters and layout"
    )
  }
  for (const width of [1440, 375, 320]) {
    await page.setViewportSize({ width, height: width > 600 ? 960 : 850 })
    step = "monitor navigation " + width
    await navigate("Workflows", width)
    const table = page.getByRole("table", { name: "Workflow runs" })
    await table.waitFor()
    const inspect = (id, rev) =>
      page.getByRole("button", {
        name: "Inspect " + id + " revision " + rev,
        exact: true,
      })
    for (const id of ["IN-5", "IN-6"])
      for (const rev of [1, 2]) await inspect(id, rev).waitFor()
    await page.evaluate(() => document.fonts.ready)
    if (process.env.TARNFIELD_SHOTS)
      await page.screenshot({
        path: join(process.env.TARNFIELD_SHOTS, "monitor-" + width + ".png"),
        animations: "disabled",
      })
    assert.equal(
      await table.evaluate(
        (t) =>
          t.scrollWidth > t.parentElement.clientWidth + 1 ||
          document.documentElement.scrollWidth > innerWidth + 1
      ),
      false
    )
    step = "monitor search " + width
    const search = page.getByLabel("Search submissions")
    await search.fill("TF-81043")
    await inspect("IN-6", 2).waitFor()
    assert.equal(await inspect("IN-5", 2).count(), 0)
    await search.fill("")
    step = "monitor filters " + width
    const filter = async (value) => {
      await page.getByRole("button", { name: /^Filter runs/ }).click()
      await page
        .getByRole("menuitemradio", { name: value, exact: true })
        .click()
    }
    await filter("Completed")
    await inspect("IN-5", 2).waitFor()
    await filter("All statuses")
    if (width === 1440) {
      step = "worker signals"
      const refresh = page.getByRole("button", { name: "Refresh", exact: true })
      for (const [health, label] of [
        ["delayed", "Worker delayed"],
        ["failed", "Check failed"],
        ["unavailable", "Status unavailable"],
        ["healthy", "Worker healthy"],
      ]) {
        fixtures.set("workflow-monitor", async (route) => {
          const response = await route.fetch()
          const data = await response.json()
          await route.fulfill({
            json: { ...data, automatic: true, worker: "local", health },
          })
        })
        await refresh.click()
        await text(label).waitFor()
        if (health !== "healthy")
          await page.getByText(/Queued submissions stay saved/).waitFor()
        else
          await page
            .getByText(/Queued submissions stay saved/)
            .waitFor({ state: "hidden" })
      }
      console.log(
        "PASS delayed and failed worker checks, unavailable status and recovery"
      )
      step = "monitor stale snapshot"
      fixtures.set("workflow-monitor", (route) =>
        route.fulfill({ status: 503, json: { error: "Offline" } })
      )
      await page.getByRole("button", { name: "Refresh", exact: true }).click()
      await text("Workflow updates unavailable").waitFor()
      assert.equal(await text("Worker healthy").count(), 0)
      await inspect("IN-5", 2).waitFor()
      fixtures.delete("workflow-monitor")
      await page.getByRole("button", { name: "Refresh", exact: true }).click()
      await text("Workflow updates unavailable").waitFor({ state: "hidden" })
      step = "idle monitor"
      await page.clock.fastForward(301000)
      await text("Updates paused").waitFor()
      let pausedReads = 0
      fixtures.set("workflow-monitor", (route) => {
        pausedReads++
        return route.continue()
      })
      await page.clock.fastForward(120000)
      assert.equal(pausedReads, 0)
      await refresh.click()
      await text("Updates paused").waitFor({ state: "hidden" })
      assert.equal(pausedReads, 1)
      fixtures.delete("workflow-monitor")
      console.log("PASS idle monitor pauses and refresh reads once")
    }
    step = "monitor open " + width
    const earlier = width === 375
    await inspect(width === 1440 ? "IN-5" : "IN-6", earlier ? 1 : 2).click()
    await text(
      earlier ? "SuperFlow history" : "Document classification"
    ).waitFor()
    await page.keyboard.press("Escape")
    await page.getByRole("dialog").waitFor({ state: "hidden" })
    await navigate("Open", width)
    console.log(
      "PASS monitor",
      width,
      "both cases, revisions, search, filter and navigation"
    )
  }
  for (const width of [1440, 375, 320]) {
    await page.setViewportSize({ width, height: width > 600 ? 960 : 812 })
    for (const [name, facts, finding] of [
      ["Birchway Office Supply", 13, "SENIOR REVIEW"],
      ["Cedar Books LLC", 12, "STANDARD REVIEW"],
    ]) {
      const id = name.split(" ")[0] + "-" + width
      step = id + " open"
      await text(name + " [SuperFlow test]").click()
      await text("Revision 2").first().waitFor()
      await tab("Agent").click()
      step = id + " read"
      await text("3 of 3 saved").waitFor()
      await text("Document classification").waitFor()
      await page
        .getByText(new RegExp("of " + facts + " readings match"))
        .waitFor()
      await shot(id + "-documents")
      step = id + " brief"
      await tab("2 · Brief").click()
      await text(finding).waitFor()
      await shot(id + "-brief")
      step = id + " broker"
      await tab("3 · Broker").click()
      await text("No broker draft").waitFor()
      await shot(id + "-broker")
      step = id + " history"
      await tab("History").click()
      await text("SuperFlow history").waitFor()
      assert.equal(await text("Completed").count(), 2)
      assert.equal(await page.getByText(/^Execution /).count(), 2)
      await shot(id + "-history")
      await page.keyboard.press("Escape")
      await page.getByRole("dialog").waitFor({ state: "hidden" })
      console.log("PASS", id, "documents, brief, broker and history")
    }
  }
  // Inject failures only in Chrome. The server refuses all workflow writes.
  for (const name of ["Birchway Office Supply", "Cedar Books LLC"]) {
    step = name + " delayed queue"
    fixtures.set("superflow-status", (route) =>
      route.fulfill({
        json: {
          pending: true,
          queued: true,
          configured: true,
          completed: 0,
          failed: false,
          message: "Still queued. No execution has started.",
        },
      })
    )
    await text(name + " [SuperFlow test]").click()
    await tab("Agent").click()
    await text("Still queued. No execution has started.").waitFor()
    assert.equal(
      await page
        .getByRole("button", {
          name: /Retry SuperFlow|Run SuperFlow|Run document read/,
        })
        .count(),
      0
    )
    await page.keyboard.press("Escape")
    await page.getByRole("dialog").waitFor({ state: "hidden" })
    fixtures.clear()
    console.log("PASS", name, "delayed queue avoids duplicate start controls")
    step = name + " interruption"
    const pending = {
      pending: true,
      configured: true,
      completed: 0,
      version: "1",
      phase: "running",
    }
    let polls = 0,
      recoveries = 0,
      offline = true
    fixtures.set("superflow-status", (route) => {
      polls++
      if (polls === 1)
        return route.fulfill({
          status: 503,
          json: { error: "Temporary connection loss" },
        })
      if (recoveries) return route.continue()
      return route.fulfill({
        json: offline
          ? pending
          : {
              ...pending,
              phase: null,
              pending: false,
              failed: true,
              recoverable: true,
              message: "Retrieve the previous execution.",
            },
      })
    })
    fixtures.set("superflow-recover", (route) => {
      recoveries++
      return route.fulfill({
        json: { ...pending, completed: 3, pending: false },
      })
    })
    fixtures.set("document-status", (route) =>
      recoveries
        ? route.continue()
        : route.fulfill({
            json: { canRun: true, configured: true, last: null },
          })
    )
    await text(name + " [SuperFlow test]").click()
    await tab("Agent").click()
    await page.getByText(/Connection interrupted/).waitFor()
    await page.getByText(/Live workflow running/).waitFor()
    assert.equal(
      await page.getByRole("button", { name: "Run document read" }).count(),
      0
    )
    await tab("2 · Brief").click()
    await text("Underwriting brief").waitFor()
    offline = false
    const recover = page.getByRole("button", {
      name: "Recover saved execution",
    })
    await recover.waitFor()
    await shot(name.split(" ")[0] + "-recover")
    await recover.click()
    await text("3 of 3 saved").waitFor()
    assert.equal(recoveries, 1)
    assert.equal(await tab("2 · Brief").getAttribute("aria-selected"), "true")
    step = name + " history recovery"
    fixtures.set("superflow-history", (route) =>
      route.fulfill({ status: 503, json: { error: "History unavailable" } })
    )
    await tab("History").click()
    const reload = page.getByRole("button", { name: "Reload history" })
    await reload.waitFor()
    fixtures.delete("superflow-history")
    await reload.click()
    await text("SuperFlow history").waitFor()
    await page.keyboard.press("Escape")
    await page.getByRole("dialog").waitFor({ state: "hidden" })
    fixtures.clear()
    console.log(
      "PASS",
      name,
      "simulated interruption, recovery, tab focus and history reload"
    )
  }
  step = "review changed while open"
  let rejected = 0
  fixtures.set("superflow-status", (route) => {
    rejected++
    return route.fulfill({
      status: 422,
      json: { error: "Refresh the inbox to check the current open review." },
    })
  })
  await text("Cedar Books LLC [SuperFlow test]").click()
  await tab("Agent").click()
  await text("Refresh the inbox to check the current open review.").waitFor()
  await text("Document classification").waitFor()
  assert.equal(rejected, 1)
  assert.equal(
    await page.getByRole("button", { name: "Retry SuperFlow" }).count(),
    0
  )
  console.log("PASS changed review blocked with a refresh instruction")
  fixtures.clear()
  await page.keyboard.press("Escape")
  await page.getByRole("dialog").waitFor({ state: "hidden" })
  await logout()
  step = "layout and page errors"
  if (problems.length) console.log(problems)
  assert.equal(problems.length, 0)
} catch (e) {
  console.error("FAIL", step, e.name)
  process.exitCode = 1
} finally {
  await browser.close()
  server.close()
  await app.close()
}
