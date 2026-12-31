import type { StaffSession } from "./workspace-client.ts"
import type { Reviewer } from "./decisions.ts"
import { assistant } from "./submissions.ts"

export const views = {
  assistant: "Assistant",
  underwriter: "Underwriter",
  senior: "Senior underwriter",
}
export type View = keyof typeof views
export function homeView(role?: string): View {
  if (role === "cuo" || role === "senior") return "senior"
  return role === "underwriter" ? "underwriter" : "assistant"
}

// Only synthetic, in-memory reviews use these identities.
const reviewers: Reviewer[] = [
  { id: "demo-senior", role: "senior", name: "Demo senior" },
]
export function viewStaff(view: View, staff?: StaffSession): StaffSession {
  if (staff)
    return homeView(staff.role) === view
      ? staff
      : { ...staff, role: "compliance", reviewers: [] }
  const persona =
    view === "assistant"
      ? assistant
      : view === "senior"
        ? reviewers[0]
        : { id: "demo-underwriter", name: "Demo underwriter" }
  return { ...persona, role: view, reviewers }
}
