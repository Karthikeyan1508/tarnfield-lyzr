import type { NextConfig } from "next"

const nextConfig: NextConfig = {
  devIndicators: false,
  ...(process.env.TARNFIELD_STATIC === "1" ? { output: "export" } : {}),
}

export default nextConfig
