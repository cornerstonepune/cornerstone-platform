import { describe, expect, it } from 'vitest'
import specJson from './flower.json'
import type { FlowerSpec } from './types'
import { validate } from './validate'
import { isHit, revisePool, trueAnswer } from './resolve'

const spec = specJson as FlowerSpec
const copy = (): FlowerSpec => JSON.parse(JSON.stringify(spec))
const v = (s: FlowerSpec, id: string) => s.variants.find((x) => x.id === id)!

describe('the shipped spec', () => {
  it('passes every rule', () => {
    expect(validate(spec)).toEqual([])
  })
  it('names 6 flowers, with both one-part-only kinds', () => {
    expect(spec.variants).toHaveLength(6)
    expect(v(spec, 'pumpkin-male').absent).toEqual(['pistil'])
    expect(v(spec, 'pumpkin-female').absent).toEqual(['stamen'])
  })
})

describe('rules a model could break', () => {
  it('every part a variant lists must exist in the vocabulary', () => {
    const s = copy()
    v(s, 'hibiscus').whorls[0].part = 'tepal'
    expect(validate(s)).toContain('hibiscus whorl names unknown part tepal')
    const t = copy()
    t.parts = t.parts.filter((p) => p.id !== 'ovule')
    expect(validate(t)).toContain('hibiscus draws ovule, which the vocabulary lacks')
  })
  it('popups ask only questions, inside the word budget', () => {
    const s = copy()
    s.parts[0].notice = ['Petals are colourful.']
    expect(validate(s)).toContain('popup petal notice is not a question: "Petals are colourful."')
    const t = copy()
    t.parts[0].does = Array(50).fill('word').join(' ')
    expect(validate(t).some((p) => p.startsWith('popup petal is'))).toBe(true)
    const u = copy()
    u.parts[0].notice = []
    expect(validate(u)).toContain('popup petal asks nothing')
  })
  it('a one-part-only flower lacks exactly one of stamens and pistil', () => {
    const s = copy()
    delete v(s, 'pumpkin-male').stamens
    v(s, 'pumpkin-male').absent = ['pistil', 'stamen']
    expect(validate(s)).toContain('pumpkin-male makes neither pollen nor seeds')
    const t = copy()
    v(t, 'pumpkin-male').absent = []
    expect(validate(t)).toContain('pumpkin-male: absent list and pistil block disagree')
    const u = copy()
    v(u, 'hibiscus').absent = ['stamen']
    expect(validate(u)).toContain('hibiscus says stamen is absent but draws it')
  })
  it('the revise game only names parts present in the current flower', () => {
    expect(revisePool(spec, v(spec, 'pumpkin-male'))).not.toContain('stigma')
    expect(revisePool(spec, v(spec, 'pumpkin-male'))).not.toContain('pistil')
    expect(revisePool(spec, v(spec, 'pumpkin-male'))).toContain('anther')
    expect(revisePool(spec, v(spec, 'pumpkin-female'))).not.toContain('stamen')
    expect(revisePool(spec, v(spec, 'hibiscus'))).not.toContain('bract')
    expect(revisePool(spec, v(spec, 'bougainvillea'))).toContain('bract')
    const s = copy()
    s.revise.parts.push('nectary')
    expect(validate(s)).toContain('revise game names unknown part nectary')
  })
  it('a click counts for the part or the group it belongs to', () => {
    expect(isHit(spec, 'stamen', 'anther')).toBe(true)
    expect(isHit(spec, 'anther', 'anther')).toBe(true)
    expect(isHit(spec, 'anther', 'filament')).toBe(false)
    expect(isHit(spec, 'pistil', 'ovule')).toBe(true)
    expect(isHit(spec, 'petal', 'sepal')).toBe(false)
  })
  it('prompts stay inside the word budget', () => {
    const s = copy()
    s.notice.push(Array(25).fill('look').join(' '))
    expect(validate(s).some((p) => p.startsWith('notice prompt over'))).toBe(true)
  })
  it('a prediction has exactly one source of truth and offers every resolver output', () => {
    const s = copy()
    s.predictions[1].resolver = 'all-have-both'
    expect(validate(s)).toContain('prediction seeds must have exactly one of answer / resolver')
    const t = copy()
    t.predictions[2].options.pop()
    expect(validate(t)).toContain('prediction most-petals lacks option neelakurinji its resolver can return')
  })
})

describe('resolvers compute the answer from the spec', () => {
  it('some flowers here have only one of the two parts', () => {
    expect(trueAnswer(spec, spec.predictions[0])).toBe('some')
  })
  it('would say all if the pumpkins were taken out', () => {
    const s = copy()
    s.variants = s.variants.filter((x) => !x.id.startsWith('pumpkin'))
    s.predictions[2].options = s.predictions[2].options.filter((o) => !o.id.startsWith('pumpkin'))
    expect(trueAnswer(s, s.predictions[0])).toBe('all')
    expect(validate(s)).toEqual([])
  })
  it('finds the lotus has the most petals, and follows the spec if a count changes', () => {
    expect(trueAnswer(spec, spec.predictions[2])).toBe('lotus')
    const s = copy()
    v(s, 'hibiscus').whorls[0].count = 40
    expect(trueAnswer(s, s.predictions[2])).toBe('hibiscus')
  })
  it('a fixed answer is returned as written', () => {
    expect(trueAnswer(spec, spec.predictions[1])).toBe('ovary')
  })
})
