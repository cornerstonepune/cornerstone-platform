import { describe, expect, it } from 'vitest'
import specJson from '../spec/flower.json'
import type { FlowerSpec, Variant } from '../spec/types'
import { countOf, layout, petalCount, presentParts } from './flower'
import { partOf } from '../spec/resolve'

const spec = specJson as FlowerSpec
const v = (id: string): Variant => spec.variants.find((x) => x.id === id)!
const radial = (p: [number, number, number]) => Math.hypot(p[0], p[2])
const azimuth = (p: [number, number, number]) => Math.atan2(p[2], p[0])

describe('whorls', () => {
  it('spaces the blades of every whorl evenly around the axis', () => {
    for (const variant of spec.variants) {
      variant.whorls.forEach((w, i) => {
        const angles = layout(variant, 0)
          .filter((p) => p.id.startsWith(`${w.part}-${i}-`))
          .map((p) => azimuth(p.position))
          .sort((a, b) => a - b)
        expect(angles).toHaveLength(w.count)
        const step = (2 * Math.PI) / w.count
        for (let k = 1; k < angles.length; k++) expect(angles[k] - angles[k - 1]).toBeCloseTo(step, 6)
      })
    }
  })
  it('counts petals across all petal whorls', () => {
    expect(petalCount(v('lotus'))).toBe(16)
    expect(countOf(v('lotus'), 'petal')).toBe(16)
    expect(countOf(v('hibiscus'), 'anther')).toBe(14)
  })
})

describe('dissection', () => {
  it('keeps every mesh and moves every off-axis part further from the axis', () => {
    for (const variant of spec.variants) {
      const whole = layout(variant, 0)
      const open = new Map(layout(variant, 1).map((p) => [p.id, p]))
      expect(open.size).toBe(whole.length)
      for (const p of whole) {
        const q = open.get(p.id)!
        // ovules stay put: the ovary turns see-through around them, that is the point of opening it
        if (p.part !== 'ovule' && radial(p.position) > 1e-6) expect(radial(q.position)).toBeGreaterThan(radial(p.position) + 0.05)
      }
    }
  })
  it('lifts the stigma and style off the ovary and makes the ovary see-through', () => {
    const whole = layout(v('hibiscus'), 0)
    const open = layout(v('hibiscus'), 1)
    const y = (ps: typeof whole, part: string) => ps.find((p) => p.part === part)!.position[1]
    expect(y(open, 'stigma')).toBeGreaterThan(y(whole, 'stigma'))
    expect(y(open, 'style')).toBeGreaterThan(y(whole, 'style'))
    expect(open.find((p) => p.part === 'ovary')!.opacity).toBeLessThan(0.3)
    expect(whole.find((p) => p.part === 'ovary')!.opacity).toBe(1)
  })
  it('clamps explode to 0..1', () => {
    expect(layout(v('lotus'), 7)).toEqual(layout(v('lotus'), 1))
    expect(layout(v('lotus'), -2)).toEqual(layout(v('lotus'), 0))
  })
})

describe('absent parts', () => {
  const groups = partOf(spec)
  it('a flower without a pistil draws no stigma, style, ovary or ovule', () => {
    const parts = new Set(layout(v('pumpkin-male'), 0).map((p) => p.part))
    for (const id of ['stigma', 'style', 'ovary', 'ovule']) expect(parts.has(id)).toBe(false)
    expect(parts.has('anther')).toBe(true)
    expect(presentParts(v('pumpkin-male'), groups).has('pistil')).toBe(false)
    expect(presentParts(v('pumpkin-male'), groups).has('stamen')).toBe(true)
  })
  it('a flower without stamens draws no anther or filament', () => {
    const parts = new Set(layout(v('pumpkin-female'), 0).map((p) => p.part))
    expect(parts.has('anther')).toBe(false)
    expect(parts.has('filament')).toBe(false)
    expect(presentParts(v('pumpkin-female'), groups).has('stamen')).toBe(false)
    expect(presentParts(v('pumpkin-female'), groups).has('pistil')).toBe(true)
  })
  it('an ovary below the petals pushes the stem down', () => {
    const stem = (id: string) => layout(v(id), 0).find((p) => p.part === 'stem')!.position[1]
    expect(stem('pumpkin-female')).toBeLessThan(stem('pumpkin-male'))
    expect(layout(v('pumpkin-female'), 0).find((p) => p.part === 'ovary')!.position[1]).toBeLessThan(0)
  })
})
