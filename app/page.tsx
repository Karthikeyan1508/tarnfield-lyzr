import { Inbox } from "@/components/inbox"
import { WorkspaceHeader } from "@/components/workspace-header"

export default function Page() {
  return (
    <>
      <WorkspaceHeader />
      <main className="mx-auto max-w-7xl px-4 py-7 sm:px-8 sm:py-11 lg:px-12">
        <Inbox />
      </main>
    </>
  )
}
