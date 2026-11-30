// Append-only, like evidence_event in the platform: a row is never edited or removed, a later row supersedes.
// Copied from prototypes/sun-earth-moon/src/evidence.ts; the flower adds the 'revise' kind for game rounds.
export interface Evidence {
  at: string
  run: number
  kind: 'predict' | 'observe' | 'revise'
  prediction?: string // predict / observe: which question
  option?: string // predict / observe: which option
  text?: string
  variant?: string // revise: which flower was showing
  part?: string // revise: the part asked for
  clicked?: string // revise: the part clicked, or absent when the clock ran out
  ms?: number // revise: how long the child took
  correct?: boolean // revise: judged by code (isHit)
}
const KEY = 'flower-evidence'
export function readEvidence(): Evidence[] {
  try {
    return JSON.parse(localStorage.getItem(KEY) ?? '[]')
  } catch {
    return []
  }
}
export function appendEvidence(rows: Evidence[]): void {
  try {
    localStorage.setItem(KEY, JSON.stringify([...readEvidence(), ...rows]))
  } catch {
    /* private window: the session still works, nothing is kept */
  }
}
