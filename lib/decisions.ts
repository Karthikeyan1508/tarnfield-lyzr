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
export type Decision = {
  action: keyof typeof decisionLabels
  reason: string
  actor: string
  role: keyof typeof roleTitles
  at: string
}

type Remote = NonNullable<Imported["remote"]>
// Presentation only. The database checks the saved evidence again at commit.
export function decisionOptions(
  role: string,
  remote: Remote,
  packet: Pick<Imported["packet"], "claimCount" | "lossPeriod">,
  day = easternDay()
) {
  const { result } = remote
  if (remote.decision || !isUnderwriter(role)) return null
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
    result.requiresReferral || result.finding === "REFERRAL_REQUIRED"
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
          ". You may decline or refer."
        : "Review the evidence before choosing an outcome.",
  } as const
}
