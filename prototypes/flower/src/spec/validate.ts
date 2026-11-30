// Is this spec usable? Every rule here is one a builder or a model could break silently.
import type { FlowerSpec } from './types'
import { layout } from '../geometry/flower'
import { present, resolverOutputs, revisePool } from './resolve'

const words = (s: string) => s.trim().split(/\s+/).filter(Boolean).length

export function validate(spec: FlowerSpec): string[] {
  const problems: string[] = []
  const vocab = new Set(spec.parts.map((p) => p.id))
  if (vocab.size !== spec.parts.length) problems.push('duplicate part ids')
  for (const p of spec.parts) {
    if (p.partOf && !vocab.has(p.partOf)) problems.push(`${p.id} is part of unknown ${p.partOf}`)
    const n = words(p.does) + p.notice.reduce((k, q) => k + words(q), 0)
    if (n > spec.wordBudget.popup) problems.push(`popup ${p.id} is ${n} words, budget ${spec.wordBudget.popup}`)
    if (p.notice.length === 0) problems.push(`popup ${p.id} asks nothing`)
    for (const q of p.notice) if (!q.trim().endsWith('?')) problems.push(`popup ${p.id} notice is not a question: "${q}"`)
  }

  if (spec.variants.length < 4) problems.push('fewer than 4 flowers: nothing to compare')
  const ids = new Set(spec.variants.map((v) => v.id))
  if (ids.size !== spec.variants.length) problems.push('duplicate variant ids')
  if (!ids.has(spec.defaultVariant)) problems.push(`default variant ${spec.defaultVariant} does not exist`)
  for (const v of spec.variants) {
    if (!v.habitat?.wash) problems.push(`${v.id} has no habitat wash`)
    for (const w of v.whorls) {
      if (!vocab.has(w.part)) problems.push(`${v.id} whorl names unknown part ${w.part}`)
      if (w.count < 1) problems.push(`${v.id} has a whorl of ${w.count} ${w.part}`)
    }
    for (const p of layout(v, 0)) if (!vocab.has(p.part)) problems.push(`${v.id} draws ${p.part}, which the vocabulary lacks`)
    const has = present(spec, v)
    for (const a of v.absent) {
      if (!vocab.has(a)) problems.push(`${v.id} says unknown part ${a} is absent`)
      else if (has.has(a)) problems.push(`${v.id} says ${a} is absent but draws it`)
    }
    if (v.absent.includes('stamen') !== !v.stamens) problems.push(`${v.id}: absent list and stamens block disagree`)
    if (v.absent.includes('pistil') !== !v.pistil) problems.push(`${v.id}: absent list and pistil block disagree`)
    if (!v.stamens && !v.pistil) problems.push(`${v.id} makes neither pollen nor seeds`)
    if (revisePool(spec, v).length === 0) problems.push(`${v.id} leaves the revise game nothing to ask`)
  }

  for (const id of spec.revise.parts) if (!vocab.has(id)) problems.push(`revise game names unknown part ${id}`)
  if (spec.revise.rounds < 1 || spec.revise.seconds < 1) problems.push('revise game needs rounds and seconds of at least 1')

  for (const q of spec.notice) if (words(q) > spec.wordBudget.prompt) problems.push(`notice prompt over ${spec.wordBudget.prompt} words: "${q}"`)
  for (const p of spec.predictions) {
    const opts = new Set(p.options.map((o) => o.id))
    if (p.options.length < 2) problems.push(`prediction ${p.id} needs 2+ options`)
    if (opts.size !== p.options.length) problems.push(`prediction ${p.id} has duplicate option ids`)
    if (!!p.answer === !!p.resolver) problems.push(`prediction ${p.id} must have exactly one of answer / resolver`)
    if (p.answer && !opts.has(p.answer)) problems.push(`prediction ${p.id} answer ${p.answer} is not an option`)
    if (p.resolver) for (const o of resolverOutputs(spec, p.resolver)) if (!opts.has(o)) problems.push(`prediction ${p.id} lacks option ${o} its resolver can return`)
  }
  if (spec.predictions.length === 0) problems.push('no predictions: a child must predict before exploring')
  if (spec.exaggerations.length === 0) problems.push('nothing declared as not to scale')
  return problems
}
