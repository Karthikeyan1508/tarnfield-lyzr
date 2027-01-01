import { CircleAlert, CircleCheck } from "lucide-react"
import { outcome, decisionLabels, type Decision } from "@/lib/decisions"
import { Badge } from "@/components/ui/badge"

export function CaseStatus({
  held,
  expired,
  decision,
}: {
  held: boolean
  expired?: boolean
  decision?: Decision | null
}) {
  if (expired)
    return (
      <Badge variant="attention">
        <CircleAlert />
        Loss report expired
      </Badge>
    )
  if (decision)
    return (
      <Badge variant="secondary">
        {decisionLabels[outcome(decision)!.action]}
      </Badge>
    )
  return held ? (
    <Badge variant="attention">
      <CircleAlert />
      Needs attention
    </Badge>
  ) : (
    <Badge variant="ready">
      <CircleCheck />
      Ready for review
    </Badge>
  )
}
