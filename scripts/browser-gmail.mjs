// Browser simulation only. The web server accepts GET requests exclusively.
// No real Gmail or workspace credentials are loaded into the browser.
import { chromium } from "playwright-core"
import { once } from "node:events"
import { createServer } from "node:http"
import { join } from "node:path"
import assert from "node:assert/strict"
import next from "next"
const app = next({ dev: false, hostname: "127.0.0.1" })
const handle = app.getRequestHandler()
const server = createServer((req, res) =>
  req.method === "GET" ? handle(req, res) : res.writeHead(403).end()
)
const browser = await chromium.launch({
  channel: process.env.BROWSER_CHANNEL || "chrome",
  headless: true,
})
try {
  await app.prepare()
  server.listen(0, "127.0.0.1")
  await once(server, "listening")
  const origin = "http://127.0.0.1:" + server.address().port
  for (const width of [1440, 375, 320]) {
    const page = await browser.newPage({
      viewport: { width, height: 940 },
      reducedMotion: "reduce",
      serviceWorkers: "block",
    })
    page.setDefaultTimeout(10000)
    let admin = true,
      connected = false,
      synced = false,
      sends = 0,
      finishes = 0
    const errors = []
    const rows = ["Birchway Office Supply", "Cedar Books LLC"].map(
      (name, i) => ({
        id: String(i),
        gmail: true,
        status: "received",
        subject: (i ? "TF-1043" : "TF-1047") + " · " + name,
        reference: i ? "TF-1043" : "TF-1047",
        address: (i ? "jordan" : "mira") + "@example.org",
        at: "2026-12-31T18:00:00Z",
        actor: "Test assistant",
        filenames: i ? ["loss-runs.pdf"] : [],
      })
    )
    page.on("pageerror", (e) => errors.push(e.message))
    await page.route("**/*", (route) => {
      const req = route.request()
      const url = new URL(req.url())
      if (url.origin !== origin) {
        errors.push("external request")
        return route.abort()
      }
      if (req.method() === "GET") return route.continue()
      const reply = (json) => route.fulfill({ json })
      const op = url.searchParams.get("op")
      switch (op) {
        case "session":
          return reply({
            staff: {
              id: "test",
              name: "Test reviewer",
              role: admin ? "compliance" : "assistant",
              administrator: admin,
              owners: [],
              reviewers: [],
            },
            records: [],
          })
        case "account":
          return reply({})
        case "gmail-status":
          return reply({
            state: connected ? "connected" : "disconnected",
            enabled: true,
            delivery: connected,
            senders: 2,
            account: "team@example.org",
          })
        case "gmail-start":
          return reply({
            url: origin + "/gmail/callback?state=fixture&code=fixture",
          })
        case "gmail-finish":
          finishes++
          connected = true
          return reply({ connected: true })
        case "mail-list":
          return reply(
            synced
              ? [
                  ...rows,
                  {
                    ...rows[0],
                    status: sends ? "accepted" : "approved",
                    eligible: true,
                    gmail: false,
                    id: "outgoing",
                    review: "review",
                    text: "Subject: Property confirmation · TF-1047\n\nPlease confirm the value.",
                  },
                ]
              : []
          )
        case "gmail-read":
          return reply({
            text:
              req.postDataJSON().id === "0"
                ? "Confirmed property value: $10,800,000"
                : "Zero claims reported.",
          })
        case "gmail-sync":
          synced = true
          return reply({ received: 2, existing: 0, skipped: 0 })
        case "gmail-send":
          if (req.postDataJSON().confirm === true) sends++
          return reply({ accepted: true })
        default:
          errors.push(op)
          return route.abort()
      }
    })
    const click = (name) =>
      page.getByRole("button", { name, exact: true }).click()
    const tab = (name) => page.getByRole("tab", { name, exact: true }).click()
    const open = async () => {
      await page.goto(origin)
      if (width >= 1024) await tab("Broker mail")
      else {
        await page.getByRole("button", { name: /^Queue ·/ }).click()
        await page.getByRole("menuitemradio", { name: /^Broker mail/ }).click()
      }
    }
    const shot = async (key) => {
      await page.evaluate(async () => {
        await document.fonts.ready
        await Promise.allSettled(
          document
            .getAnimations()
            .filter((a) => a.effect?.getTiming().iterations !== Infinity)
            .map((a) => a.finished)
        )
      })
      assert(
        await page.evaluate(
          () =>
            document.documentElement.scrollWidth <= innerWidth + 1 &&
            Array.from(document.querySelectorAll('[role="dialog"]')).every(
              (el) => el.scrollWidth <= el.clientWidth + 1
            )
        )
      )
      if (process.env.TARNFIELD_SHOTS)
        await page.screenshot({
          path: join(
            process.env.TARNFIELD_SHOTS,
            "gmail-" + key + "-" + width + ".png"
          ),
        })
    }
    await open()
    await click("Connect Gmail")
    await shot("consent")
    await click("Continue to Google")
    await page.getByRole("button", { name: "Reconnect Gmail" }).waitFor()
    assert.equal(finishes, 1)
    assert(!page.url().includes("code="))
    assert.equal(
      await page.getByRole("button", { name: "Sync Gmail" }).count(),
      0
    )
    admin = false
    await open()
    await click("Sync Gmail")
    await page.getByText(/2 received/).waitFor()
    await page.getByText(/TF-1043 · Cedar/).waitFor()
    assert.equal(
      await page.getByRole("button", { name: "Disconnect" }).count(),
      0
    )
    await shot("inbox")
    for (const [i, text] of [
      "Confirmed property value: $10,800,000",
      "Zero claims reported.",
    ].entries()) {
      await page.getByRole("button", { name: "Review message" }).nth(i).click()
      await click("Read email")
      await page.getByText(text, { exact: true }).waitFor()
      await shot("read" + i)
      await page.keyboard.press("Escape")
      await page.getByRole("dialog").waitFor({ state: "hidden" })
    }
    await tab("Outgoing")
    await click("Review message")
    await click("Review Gmail send")
    await shot("confirmation")
    assert.equal(sends, 0)
    await click("Confirm and send email")
    await page.getByText("Accepted by Gmail", { exact: true }).waitFor()
    assert.equal(sends, 1)
    assert.deepEqual(errors, [])
    console.log(
      "PASS simulated Gmail consent, shared inbox, both messages and confirmed send",
      width
    )
    await page.close()
  }
} finally {
  await browser.close()
  server.close()
  await app.close()
}
