// Append-only, like evidence_event in the platform: a row is never edited or removed, a later row supersedes.
export interface Evidence {
  at: string
  run: number
  kind: 'predict' | 'observe'
  prediction: string
  option: string
  text?: string
}
const KEY = 'sun-earth-moon-evidence'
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
