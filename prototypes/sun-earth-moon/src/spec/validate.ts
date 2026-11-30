// Is this spec usable? Every rule here is one a builder or a model could break silently.
import type { SceneSpec } from './types'
import { resolverOutputs } from '../physics/scene'

const words = (s: string) => s.trim().split(/\s+/).filter(Boolean).length

export function validate(spec: SceneSpec): string[] {
  const problems: string[] = []
  const ids = new Set(spec.bodies.map((b) => b.id))
  for (const b of spec.bodies) {
    if (b.orbit && !ids.has(b.orbit.around)) problems.push(`${b.id} orbits unknown body ${b.orbit.around}`)
    if (b.tidallyLockedTo && !ids.has(b.tidallyLockedTo)) problems.push(`${b.id} locked to unknown body ${b.tidallyLockedTo}`)
    if (b.orbit && (b.orbit.e < 0 || b.orbit.e >= 1)) problems.push(`${b.id} eccentricity out of range`)
  }
  if (!spec.bodies.some((b) => b.emissive)) problems.push('no light source: one body must be emissive')
  for (const h of spec.hotspots) {
    if (!ids.has(h.body)) problems.push(`hotspot for unknown body ${h.body}`)
    const n = words(h.does) + h.notice.reduce((k, q) => k + words(q), 0)
    if (n > spec.wordBudget.popup) problems.push(`hotspot ${h.body} is ${n} words, budget ${spec.wordBudget.popup}`)
    if (h.notice.length === 0) problems.push(`hotspot ${h.body} asks nothing`)
    for (const q of h.notice) if (!q.trim().endsWith('?')) problems.push(`hotspot ${h.body} notice is not a question: "${q}"`)
  }
  for (const q of spec.notice) if (words(q) > spec.wordBudget.prompt) problems.push(`notice prompt over ${spec.wordBudget.prompt} words: "${q}"`)
  for (const p of spec.predictions) {
    const opts = new Set(p.options.map((o) => o.id))
    if (p.options.length < 2) problems.push(`prediction ${p.id} needs 2+ options`)
    if (opts.size !== p.options.length) problems.push(`prediction ${p.id} has duplicate option ids`)
    if (!!p.answer === !!p.resolver) problems.push(`prediction ${p.id} must have exactly one of answer / resolver`)
    if (p.answer && !opts.has(p.answer)) problems.push(`prediction ${p.id} answer ${p.answer} is not an option`)
    if (p.resolver) for (const o of resolverOutputs[p.resolver]) if (!opts.has(o)) problems.push(`prediction ${p.id} lacks option ${o} its resolver can return`)
  }
  if (spec.predictions.length === 0) problems.push('no predictions: a child must predict before exploring')
  if (spec.exaggerations.length === 0) problems.push('nothing declared as not to scale')
  const presetIds = new Set(spec.presets.map((p) => p.id))
  if (presetIds.size !== spec.presets.length) problems.push('duplicate preset ids')
  return problems
}
