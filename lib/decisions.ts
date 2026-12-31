import { checkLoss, easternDay } from "../reference/appetite.ts"
import type { Imported } from "./intake/model.ts"

export const roleTitles = {
  underwriter: "Underwriter",
  senior: "Senior underwriter",
  cuo: "Chief Underwriting Officer",
}
export function isUnderwriter(role: string): role is keyof typeof roleTitles {
  return Object.hasOwn(roleTitles, role)
}
export const decisionLabels = {
  quote: "Quote recorded",
  decline: "Declined",
  refer: "Referred",
}
export type Reviewer = { id: string; name: string; role: "senior" | "cuo" }
type Signature = {
  revision?: number
  actorId: string
  actor: string
  role: keyof typeof roleTitles
  at: string
  reason: string
}
export type ReferralEvent = Signature & { id: string } & (
    | {
        event: "referral_assigned"
        assigneeId: string
        assignee: string
        assigneeRole: Reviewer["role"]
      }
    | { event: "referral_resolved"; action: "quote" | "decline" }
  )
export type Decision = Signature & {
  events: ReferralEvent[]
  action: keyof typeof decisionLabels
}

export function outcome(decision?: Decision | null) {
  const last = decision?.events.at(-1)
  return last?.event === "referral_resolved" ? last : decision
}
export function reviewerName(decision?: Decision | null) {
  const last = decision?.events.at(-1)
  if (last?.event === "referral_assigned") return last.assignee
  if (decision?.action === "refer" && !last) return "Unassigned"
  return outcome(decision)?.actor
}

export function expiredReferral(
  record: Pick<Imported["packet"], "claimCount" | "lossPeriod">,
  decision: Decision | null | undefined,
  day: string
) {
  return (
    outcome(decision)?.action === "refer" &&
    checkLoss(record.claimCount, record.lossPeriod, day).includes(
      "STALE_LOSS_REPORT"
    )
  )
}

type Remote = NonNullable<Imported["remote"]>
// Presentation only. The database checks the saved evidence again at commit.
export function decisionOptions(
  role: string,
  remote: Pick<Remote, "result" | "decision">,
  packet: Pick<Imported["packet"], "claimCount" | "lossPeriod">,
  day = easternDay(),
  resolving = false
) {
  const { result } = remote
  if (!isUnderwriter(role)) return null
  if (resolving) {
    if (
      role === "underwriter" ||
      outcome(remote.decision)?.action !== "refer" ||
      remote.decision?.events.at(-1)?.event !== "referral_assigned"
    )
      return null
  } else if (remote.decision) return null
  if (result.finding === "HOLD" || result.issues.length)
    return {
      blocked: true,
      message: "Resolve the evidence hold before recording a decision.",
    } as const
  if (checkLoss(packet.claimCount, packet.lossPeriod, day).length)
    return {
      blocked: true,
      message:
        "The loss history needs a fresh review. Ask an assistant for updated evidence.",
    } as const
  const referOnly =
    !resolving &&
    (result.requiresReferral || result.finding === "REFERRAL_REQUIRED")
  const min =
    result.authority && isUnderwriter(result.authority)
      ? result.authority
      : null
  const canQuote =
    !!min && (min === "underwriter" || role === "cuo" || role === min)
  return {
    blocked: false,
    referOnly,
    canQuote: !referOnly && canQuote,
    message: referOnly
      ? "Guide exception. Only referral is available."
      : !canQuote
        ? "Quoting requires " +
          (min ? roleTitles[min] : "a verified authority level") +
          (resolving
            ? ". You may decline or reassign."
            : ". You may decline or refer.")
        : "Review the evidence before choosing an outcome.",
  } as const
}
