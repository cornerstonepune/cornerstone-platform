import { describe, expect, it } from 'vitest'
import specJson from './sun-earth-moon.json'
import type { SceneSpec } from './types'
import { validate } from './validate'

const S = specJson as SceneSpec
const clone = (): SceneSpec => JSON.parse(JSON.stringify(S))

describe('the shipped spec', () => {
  it('is valid', () => expect(validate(S)).toEqual([]))
})

describe('validate catches what a builder or model could break silently', () => {
  it('a popup over its word budget', () => {
    const s = clone()
    s.hotspots[0].does = Array(50).fill('word').join(' ')
    expect(validate(s).join()).toMatch(/budget/)
  })
  it('a prediction with both an answer and a resolver, or neither', () => {
    const s = clone()
    s.predictions[0].resolver = 'eclipses-per-year'
    expect(validate(s).join()).toMatch(/exactly one/)
    delete s.predictions[0].resolver
    delete s.predictions[0].answer
    expect(validate(s).join()).toMatch(/exactly one/)
  })
  it('a body orbiting nothing, and a notice that states instead of asks', () => {
    const s = clone()
    s.bodies[2].orbit!.around = 'mars'
    s.hotspots[1].notice[0] = 'The Earth moves fastest near the Sun.'
    const out = validate(s).join()
    expect(out).toMatch(/unknown body mars/)
    expect(out).toMatch(/not a question/)
  })
  it('a prediction whose options cannot hold what its resolver returns', () => {
    const s = clone()
    s.predictions[1].options = s.predictions[1].options.filter((o) => o.id !== 'few')
    expect(validate(s).join()).toMatch(/lacks option few/)
  })
})
