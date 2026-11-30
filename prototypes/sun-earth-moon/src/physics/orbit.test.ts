import { describe, expect, it } from 'vitest'
import specJson from '../spec/sun-earth-moon.json'
import type { SceneSpec } from '../spec/types'
import { anomaly, eccentricAnomaly, facingDirection, findExtremum, normalize, orbitPosition, rad, sub, TAU } from './orbit'
import { axisSunAlignment, eclipsesPerYear, placed, positions, presetDay, sunEarthMoonAngle, trueAnswer } from './scene'

const S = specJson as SceneSpec
const earth = S.bodies.find((b) => b.id === 'earth')!
const moon = S.bodies.find((b) => b.id === 'moon')!
const E = earth.orbit!
const M = moon.orbit!

describe('Kepler', () => {
  it('solves M = E − e·sinE', () => {
    for (let M = 0; M < TAU; M += 0.37) for (const e of [0, 0.2, 0.7]) expect(eccentricAnomaly(M, e) - e * Math.sin(eccentricAnomaly(M, e))).toBeCloseTo(M, 10)
  })
  it('is nearest the Sun at t = 0 and farthest half a period later', () => {
    expect(anomaly(E, 0).r).toBeCloseTo(E.a * (1 - E.e), 9)
    expect(anomaly(E, E.periodDays / 2).r).toBeCloseTo(E.a * (1 + E.e), 9)
  })
  it('sweeps angle faster near the Sun (second law)', () => {
    const dt = 0.01
    const near = anomaly(E, dt).nu - anomaly(E, 0).nu
    const far = anomaly(E, E.periodDays / 2 + dt).nu - anomaly(E, E.periodDays / 2).nu
    expect(near).toBeGreaterThan(far * 2)
  })
  it('comes back after one period', () => {
    const a = orbitPosition(E, 17), b = orbitPosition(E, 17 + E.periodDays)
    for (let i = 0; i < 3; i++) expect(a[i]).toBeCloseTo(b[i], 7)
  })
  it('tilts the Moon out of the plane by the declared inclination, and not at the nodes', () => {
    const tPeri = (-(M.phaseDeg ?? 0) / 360) * M.periodDays
    expect(orbitPosition(M, tPeri)[1]).toBeCloseTo(0, 9) // perigee sits on the line of nodes (nodeDeg 0)
    let maxY = 0
    for (let t = 0; t < M.periodDays; t += 0.01) maxY = Math.max(maxY, Math.abs(orbitPosition(M, t)[1]))
    expect(maxY).toBeCloseTo(M.a * Math.sqrt(1 - M.e * M.e) * Math.sin(rad(M.inclinationDeg!)), 1) // semi-minor axis, tilted
  })
})

describe('placing bodies', () => {
  it('the Moon always shows the same face to the Earth', () => {
    for (let t = 0.3; t < 400; t += 7.7) {
      const p = placed(S, t)
      const d = sub(p.earth.position, p.moon.position)
      const flat = normalize([d[0], 0, d[2]])
      const f = facingDirection(p.moon.spin)
      expect(f[0] * flat[0] + f[2] * flat[2]).toBeCloseTo(1, 9)
    }
  })
  it('the Earth spins once a day', () => {
    expect(placed(S, 1).earth.spin).toBeCloseTo(TAU, 9)
  })
  it('the Sun stays at the origin', () => {
    expect(positions(S, 123)[0 as unknown as string] ?? positions(S, 123).sun).toEqual([0, 0, 0])
  })
})

describe('presets are found, not typed', () => {
  const day = (id: string) => presetDay(S, S.presets.find((p) => p.id === id)!)
  it('new moon: Moon nearly in line with the Sun; full moon: nearly opposite', () => {
    expect(sunEarthMoonAngle(S, day('new-moon'))).toBeLessThan(rad(M.inclinationDeg!) + 0.02)
    expect(sunEarthMoonAngle(S, day('full-moon'))).toBeGreaterThan(Math.PI - rad(M.inclinationDeg!) - 0.02)
  })
  it('solar eclipse is the tightest new moon of the year', () => {
    expect(sunEarthMoonAngle(S, day('solar-eclipse'))).toBeLessThanOrEqual(sunEarthMoonAngle(S, day('new-moon')) + 1e-6)
    expect(sunEarthMoonAngle(S, day('solar-eclipse'))).toBeLessThan(0.05)
  })
  it('equinox: axis square to the Sun; solstice: leaning by the tilt', () => {
    expect(axisSunAlignment(S, day('equinox'))).toBeLessThan(0.005)
    expect(axisSunAlignment(S, day('solstice'))).toBeCloseTo(Math.sin(rad(earth.axialTiltDeg!)), 2)
  })
  it('findExtremum finds a plain minimum and the first trough', () => {
    expect(findExtremum((t) => (t - 3) ** 2, 0, 10, 'min', 'global')).toBeCloseTo(3, 6)
    expect(findExtremum(Math.sin, 0, 20, 'min', 'first')).toBeCloseTo((3 * Math.PI) / 2, 6)
    expect(findExtremum(Math.sin, 0, 20, 'max', 'first')).toBeCloseTo(Math.PI / 2, 6)
  })
})

describe('eclipses', () => {
  it('happen a few times a year with the tilted Moon path, and every month without the tilt', () => {
    const n = eclipsesPerYear(S)
    expect(n).toBeGreaterThanOrEqual(1)
    expect(n).toBeLessThanOrEqual(6)
    const flat: SceneSpec = JSON.parse(JSON.stringify(S))
    flat.bodies.find((b) => b.id === 'moon')!.orbit!.inclinationDeg = 0
    expect(eclipsesPerYear(flat)).toBeGreaterThanOrEqual(10)
  })
  it('the code, not the spec, answers "how often"', () => {
    expect(trueAnswer(S, S.predictions.find((p) => p.id === 'how-often')!)).toBe('few')
    expect(trueAnswer(S, S.predictions.find((p) => p.id === 'shadow')!)).toBe('earth')
  })
})
