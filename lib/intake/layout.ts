// Match labels at the start of a line and preserve the printed value for citations.
const aliases: Record<string, string[]> = {
  "Legal name": ["Named insured", "Applicant name"],
  "Requested coverage": ["Coverage requested"],
  "Primary operations": ["Business activity"],
  "Annual revenue": ["Annual sales"],
  "Total property value": ["Total insured value"],
  "Requested effective date": ["Effective date"],
  "Liability limit per occurrence": ["GL per occurrence"],
  "Property locations": ["Number of locations"],
  "Construction (all sites)": ["Construction type"],
  "Lines covered": ["Coverage lines"],
  "Reported claims": ["Claim count"],
  "Report issued": ["Issue date"],
  "Observation period": ["Loss period"],
}
export function printedValue(line: string, label: string) {
  for (const title of [label, ...(aliases[label] ?? [])]) {
    if (line.slice(0, title.length).toLowerCase() !== title.toLowerCase())
      continue
    const sep = line.slice(title.length).match(/^(?:\s*:\s*|\s+[-–]\s+|\s+)/)
    if (sep) return line.slice(title.length + sep[0].length).trim()
  }
}
export const locationSheet = (title: string) =>
  /^Locations(?: [1-9]\d?)?$/.test(title)
