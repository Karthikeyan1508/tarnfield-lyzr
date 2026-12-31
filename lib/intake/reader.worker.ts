import { readPacket } from "./reader.ts"
import type { Packet } from "./model.ts"

export type ReadResult =
  { type: "packet"; packet: Packet } | { type: "failure"; error: string }

self.onmessage = async ({ data }: MessageEvent<File[]>) => {
  try {
    self.postMessage({
      type: "packet",
      packet: await readPacket(data),
    } satisfies ReadResult)
  } catch (error) {
    self.postMessage({
      type: "failure",
      error:
        error instanceof Error
          ? error.message
          : "Unable to read this submission.",
    } satisfies ReadResult)
  }
}
