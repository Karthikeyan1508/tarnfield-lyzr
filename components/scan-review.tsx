"use client"
import { useEffect, useRef, useState } from "react"
import { ScanText } from "lucide-react"
import { Alert, AlertTitle, AlertDescription } from "@/components/ui/alert"
import { Button } from "@/components/ui/button"

type Page = { page: number; text: string; confidence: number }
async function recognize(
  file: File,
  signal: AbortSignal,
  progress: (message: string) => void
) {
  const [{ getDocumentProxy, renderPageAsImage }, Tesseract] =
    await Promise.all([import("unpdf"), import("tesseract.js")])
  signal.throwIfAborted()
  const pdf = await getDocumentProxy(new Uint8Array(await file.arrayBuffer()), {
    maxImageSize: 12000000,
    isOffscreenCanvasSupported: false,
  })
  let worker: import("tesseract.js").Worker | undefined
  const stop = () => {
    void worker?.terminate()
    worker = undefined
  }
  signal.addEventListener("abort", stop, { once: true })
  try {
    signal.throwIfAborted()
    const root = location.origin + "/ocr"
    worker = await Tesseract.createWorker("eng", 1, {
      workerPath: root + "/worker.min.js",
      langPath: root,
      corePath: root,
      workerBlobURL: false,
      cacheMethod: "none",
      errorHandler: () => {},
    })
    const pages: Page[] = []
    const limit = Math.min(pdf.numPages, 5)
    for (let page = 1; page <= limit; page++) {
      signal.throwIfAborted()
      progress("Reading page " + page + " of " + limit + "…")
      const image = await renderPageAsImage(pdf, page, {
        width: 1500,
        maxCanvasPixels: 16000000,
      })
      signal.throwIfAborted()
      const { data } = await worker.recognize(
        new Blob([new Uint8Array(image)], { type: "image/png" })
      )
      pages.push({
        page,
        text: data.text.trim().slice(0, 8000),
        confidence: Math.round(data.confidence),
      })
    }
    return { pages, total: pdf.numPages }
  } finally {
    signal.removeEventListener("abort", stop)
    stop()
    await pdf.loadingTask.destroy()
  }
}

export function ScanReview({ file }: { file: File }) {
  const current = useRef<AbortController | null>(null)
  const [status, setStatus] = useState("")
  const [result, setResult] = useState<Awaited<ReturnType<typeof recognize>>>()
  const [error, setError] = useState("")
  useEffect(() => () => current.current?.abort(), [])
  function cancel() {
    current.current?.abort()
    setStatus("")
  }
  async function run() {
    const c = new AbortController()
    current.current = c
    setStatus("Loading English OCR…")
    setError("")
    const timeout = setTimeout(() => {
      cancel()
      setError("Reading took too long. Request a searchable copy.")
    }, 90000)
    c.signal.addEventListener("abort", () => clearTimeout(timeout), {
      once: true,
    })
    try {
      const out = await recognize(file, c.signal, setStatus)
      if (!c.signal.aborted) setResult(out)
    } catch {
      if (!c.signal.aborted)
        setError(
          "Could not read this scan. Ask the broker for a searchable PDF."
        )
    } finally {
      clearTimeout(timeout)
      if (!c.signal.aborted) setStatus("")
    }
  }
  return (
    <Alert>
      <ScanText />
      <AlertTitle className="wrap-anywhere">{file.name}</AlertTitle>
      <AlertDescription className="flex flex-col items-start gap-3">
        <p>
          English OCR runs on this device for up to five pages. Check the text
          against the original. It cannot clear a hold or change case facts.
        </p>
        {error && <p role="alert">{error}</p>}
        {status && <p role="status">{status}</p>}
        {result ? (
          <div className="max-h-60 w-full space-y-4 overflow-y-auto">
            {result.pages.map((p) => (
              <div key={p.page}>
                <p className="font-medium text-foreground">
                  Page {p.page} of {result.total} · Unverified · {p.confidence}%
                  OCR confidence
                </p>
                <p className="mt-1 wrap-anywhere whitespace-pre-wrap">
                  {p.text || "No text detected."}
                </p>
                {p.text.length === 8000 && (
                  <p>Text shortened. Check the original page.</p>
                )}
              </div>
            ))}
            {result.total > 5 && <p>Check remaining pages manually.</p>}
          </div>
        ) : (
          <Button
            variant="outline"
            size="sm"
            type="button"
            onClick={status ? cancel : run}
          >
            {status ? "Cancel OCR" : "Read scan with OCR"}
          </Button>
        )}
      </AlertDescription>
    </Alert>
  )
}
