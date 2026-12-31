import type { ReadResult } from "./reader.worker"
import type { Packet } from "./model"

export function analyze(files: File[], signal: AbortSignal) {
  return new Promise<Packet>((resolve, reject) => {
    signal.throwIfAborted()
    const worker = new Worker(new URL("./reader.worker.ts", import.meta.url), {
      type: "module",
    })
    const timeout = setTimeout(
      () => fail("Reading took too long. Try a smaller packet."),
      30000
    )
    function stop() {
      clearTimeout(timeout)
      signal.removeEventListener("abort", cancel)
      worker.terminate()
    }
    function fail(message: string) {
      stop()
      reject(new Error(message))
    }
    function cancel() {
      fail("Reading cancelled.")
    }
    signal.addEventListener("abort", cancel, { once: true })
    worker.onerror = () =>
      fail("The document reader could not start. Refresh and try again.")
    worker.onmessage = ({ data }: MessageEvent<ReadResult>) => {
      // PDF.js can post its own worker startup message before our result.
      if (data?.type !== "packet" && data?.type !== "failure") return
      stop()
      if (data.type === "failure") reject(new Error(data.error))
      else resolve(data.packet)
    }
    worker.postMessage(files)
  })
}

export async function examplePacket(signal: AbortSignal) {
  return Promise.all(
    ["email.txt", "application.pdf", "schedule.xlsx", "loss-runs.pdf"].map(
      async (name) => {
        const response = await fetch("/demo/intake/" + name, { signal })
        if (!response.ok)
          throw new Error("Sample unavailable. Please try again.")
        return new File([await response.blob()], name)
      }
    )
  )
}
