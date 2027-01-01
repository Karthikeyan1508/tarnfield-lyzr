import { chromium } from "playwright-core"
import { once } from "node:events"
import { createServer } from "node:http"
import { join } from "node:path"
import assert from "node:assert/strict"
import next from "next"
import { pdfFixture } from "../tests/helpers/pdf.mjs"

process.env.TARNFIELD_SUPERFLOW_AUTO = "0"
const app = next({ dev: false, hostname: "127.0.0.1" })
const handle = app.getRequestHandler()
const server = createServer((req, res) => {
  if (req.method !== "GET") {
    res.writeHead(403).end()
    return
  }
  return handle(req, res)
})
const browser = await chromium.launch({
  channel: process.env.BROWSER_CHANNEL || "chrome",
  headless: true,
})
try {
  let origin = "https://tarnfield-lyzr.onrender.com"
  if (!process.argv.includes("--hosted")) {
    await app.prepare()
    server.listen(0, "127.0.0.1")
    await once(server, "listening")
    origin = "http://127.0.0.1:" + server.address().port
  }
  for (const [name, ref, width] of [
    ["Birchway Office Supply", "TF-1047", 1280],
    ["Cedar Books LLC", "TF-1043", 375],
  ]) {
    const page = await browser.newPage({
      viewport: { width, height: 895 },
      serviceWorkers: "block",
    })
    const unexpected = []
    await page.route("**/*", (route) => {
      const req = route.request()
      const url = new URL(req.url())
      if (url.origin === origin) {
        if (
          url.pathname === "/api/workspace" &&
          url.searchParams.get("op") === "session"
        )
          return route.fulfill({ json: { demo: true } })
        if (req.method() === "GET") return route.continue()
      }
      unexpected.push(url.origin)
      return route.abort()
    })
    page.on("pageerror", (e) => console.log(e.message.slice(0, 100)))
    page.on("response", (r) => {
      if (r.status() >= 400) console.log(r.status(), new URL(r.url()).pathname)
    })
    await page.goto(origin)
    const jpeg = await page.evaluate(
      ([name, ref]) => {
        const c = document.createElement("canvas")
        c.width = 1200
        c.height = 600
        const ctx = c.getContext("2d")
        ctx.fillStyle = "white"
        ctx.fillRect(0, 0, 1200, 600)
        ctx.fillStyle = "black"
        ctx.font = "54px Arial"
        ;[name, ref, "Synthetic application", "For manual review"].forEach(
          (s, i) => ctx.fillText(s, 60, 110 + i * 100)
        )
        return c.toDataURL("image/jpeg", 0.95).split(",")[1]
      },
      [name, ref]
    )
    const click = (name) =>
      page.getByRole("button", { name, exact: true }).click({ timeout: 12000 })
    await click("New submission")
    await page.locator("#packet-files").setInputFiles({
      name: ref + ".pdf",
      mimeType: "application/pdf",
      buffer: pdfFixture(Buffer.from(jpeg, "base64")),
    })
    await click("Read documents")
    await click("Read scan with OCR")
    const dialog = page.getByRole("dialog")
    await dialog
      .getByText(/OCR confidence|Could not read this scan|too long/)
      .first()
      .waitFor({ timeout: 96000 })
    const body = await dialog.innerText()
    assert(
      body.includes(name) && body.includes(ref) && body.includes("Unverified"),
      body
    )
    assert(
      await dialog.getByRole("button", { name: "Add to inbox" }).isDisabled()
    )
    assert(await dialog.evaluate((el) => el.scrollWidth <= el.clientWidth + 1))
    assert.deepEqual(unexpected, [])
    await dialog.getByText(/OCR confidence/).scrollIntoViewIfNeeded()
    if (process.env.TARNFIELD_SHOTS)
      await page.screenshot({
        path: join(process.env.TARNFIELD_SHOTS, "scan-" + ref + ".png"),
      })
    console.log(
      "PASS",
      name,
      "local image-only recognition, manual hold, no external requests"
    )
    await page.close()
  }
} finally {
  await browser.close()
  if (server.listening) {
    server.close()
    await app.close()
  }
}
