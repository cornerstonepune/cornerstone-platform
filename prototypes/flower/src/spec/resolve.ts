// Answers and game pools the code works out from the spec. Pure: no I/O, no three.js.
import type { FlowerSpec, Prediction, Resolver, Variant } from './types'
import { petalCount, presentParts } from '../geometry/flower'

export const partOf = (spec: FlowerSpec): Record<string, string | undefined> =>
  Object.fromEntries(spec.parts.map((p) => [p.id, p.partOf]))

/** Part ids this variant really has, groups included. */
export const present = (spec: FlowerSpec, v: Variant) => presentParts(v, partOf(spec))

const resolvers: Record<Resolver, (spec: FlowerSpec) => string> = {
  'all-have-both': (spec) => {
    const both = spec.variants.filter((v) => present(spec, v).has('stamen') && present(spec, v).has('pistil')).length
    return both === spec.variants.length ? 'all' : both === 0 ? 'none' : 'some'
  },
  'most-petals': (spec) => spec.variants.reduce((best, v) => (petalCount(v) > petalCount(best) ? v : best)).id,
}

/** Every option id a resolver can return for this spec, so validate() can check the prediction offers them all. */
export const resolverOutputs = (spec: FlowerSpec, r: Resolver): string[] =>
  r === 'all-have-both' ? ['all', 'some', 'none'] : spec.variants.map((v) => v.id)

/** The option id a child should have observed, from the spec's fixed answer or by computing it from the spec. */
export function trueAnswer(spec: FlowerSpec, p: Prediction): string {
  if (p.answer) return p.answer
  if (p.resolver) return resolvers[p.resolver](spec)
  throw new Error(`prediction ${p.id} has neither answer nor resolver`)
}

/** Parts the revise game may ask for in this variant: the spec's list, minus anything this flower does not have. */
export const revisePool = (spec: FlowerSpec, v: Variant): string[] => spec.revise.parts.filter((id) => present(spec, v).has(id))

/** A click on mesh part `clicked` answers the ask for `target` if it is that part or belongs to that group. */
export const isHit = (spec: FlowerSpec, target: string, clicked: string) => clicked === target || partOf(spec)[clicked] === target
