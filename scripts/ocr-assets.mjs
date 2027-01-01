import { mkdir, copyFile } from "node:fs/promises"
// Serve the worker, model and LSTM engines locally. No third-party fetches.
const dest = "public/ocr/"
await mkdir(dest, { recursive: true })
const assets = [
  "tesseract.js/dist/worker.min.js",
  "@tesseract.js-data/eng/4.0.0_best_int/eng.traineddata.gz",
  ...["", "-simd", "-relaxedsimd"].map(
    (variant) => "tesseract.js-core/tesseract-core" + variant + "-lstm.wasm.js"
  ),
]
for (const src of assets)
  await copyFile("node_modules/" + src, dest + src.split("/").at(-1))
