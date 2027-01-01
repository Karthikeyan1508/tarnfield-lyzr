export type Line = { label: string; value: string; note?: string }
export type CaseReport = {
  id: string
  name: string
  reference: string
  revision: number
  generated: string
  status: string
  sections: { title: string; lines: Line[] }[]
}
