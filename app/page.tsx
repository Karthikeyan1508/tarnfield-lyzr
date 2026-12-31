import { Workspace } from "@/components/workspace"

export default function Page() {
  return <Workspace preview={process.env.TARNFIELD_STATIC === "1"} />
}
