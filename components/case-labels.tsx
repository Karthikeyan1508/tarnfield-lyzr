import {
  BookOpen,
  Factory,
  HardHat,
  PenTool,
  Waves,
  CircleAlert,
  CircleCheck,
} from "lucide-react"
import { outcome, decisionLabels, type Decision } from "@/lib/decisions"
import { Badge } from "@/components/ui/badge"
import { cn } from "@/lib/utils"

const industries = {
  "Precision parts manufacturing": [Factory, "bg-slate-ink/10 text-slate-ink"],
  "Commercial laundry": [Waves, "bg-ocean/10 text-ocean"],
  "Book distribution": [BookOpen, "bg-ready/10 text-ready"],
  "Tower crane rental with operators": [
    HardHat,
    "bg-attention/10 text-attention",
  ],
  "Interior design consulting": [PenTool, "bg-iris/10 text-iris"],
} as const

export function IndustryMark({ industry }: { industry: string }) {
  const [Icon, tint] = industries[industry as keyof typeof industries] ?? [
    Factory,
    "bg-muted text-muted-foreground",
  ]
  return (
    <span
      aria-hidden
      className={cn(
        "flex size-9 shrink-0 items-center justify-center rounded-lg",
        tint
      )}
    >
      <Icon className="size-5" strokeWidth={1.75} />
    </span>
  )
}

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
