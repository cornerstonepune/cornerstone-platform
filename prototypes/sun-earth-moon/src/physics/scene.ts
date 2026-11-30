// The spec read through the maths: where every body is at day t, what the presets resolve to, what a prediction's
// true answer is. Still pure: no three.js, no DOM.
import type { Preset, Prediction, SceneSpec } from '../spec/types'
import { add, angleBetween, dot, facingAngle, findExtremum, normalize, orbitPosition, rayMiss, sub, tiltedAxis, TAU, type Vec3 } from './orbit'

export interface Placed {
  position: Vec3
  spin: number // rotation about y, radians
}

export function positions(spec: SceneSpec, t: number): Record<string, Vec3> {
  const out: Record<string, Vec3> = {}
  const place = (id: string): Vec3 => {
    if (out[id]) return out[id]
    const b = spec.bodies.find((x) => x.id === id)
    if (!b) throw new Error(`no body ${id}`)
    out[id] = b.orbit ? add(place(b.orbit.around), orbitPosition(b.orbit, t)) : [0, 0, 0]
    return out[id]
  }
  for (const b of spec.bodies) place(b.id)
  return out
}

export function placed(spec: SceneSpec, t: number): Record<string, Placed> {
  const pos = positions(spec, t)
  const out: Record<string, Placed> = {}
  for (const b of spec.bodies) {
    const spin = b.tidallyLockedTo ? facingAngle(pos[b.id], pos[b.tidallyLockedTo]) : TAU * t * (b.spinPerDay ?? 0)
    out[b.id] = { position: pos[b.id], spin }
  }
  return out
}

/** Angle at the Earth between the directions to the Sun and to the Moon: 0 at new moon, π at full moon. */
export function sunEarthMoonAngle(spec: SceneSpec, t: number): number {
  const p = positions(spec, t)
  return angleBetween(sub(p.sun, p.earth), sub(p.moon, p.earth))
}

/** |cos| of the angle between Earth's axis and the Sun direction: 0 at an equinox, largest at a solstice. */
export function axisSunAlignment(spec: SceneSpec, t: number): number {
  const p = positions(spec, t)
  const earth = spec.bodies.find((b) => b.id === 'earth')!
  return Math.abs(dot(tiltedAxis(earth.axialTiltDeg ?? 0), normalize(sub(p.sun, p.earth))))
}

const measures = { 'sun-earth-moon-angle': sunEarthMoonAngle, 'axis-sun-alignment': axisSunAlignment }

/** The day a preset names, found by searching the year, never typed in. */
export function presetDay(spec: SceneSpec, preset: Preset): number {
  const f = (t: number) => measures[preset.of](spec, t)
  const [kind, which] = preset.find === 'first-min' ? ['min', 'first'] : preset.find === 'first-max' ? ['max', 'first'] : preset.find === 'global-min' ? ['min', 'global'] : ['max', 'global']
  return findExtremum(f, spec.time.startDay, spec.time.endDay, kind as 'min' | 'max', which as 'first' | 'global')
}

/** Does the Moon's shadow (a cone from the Sun through the Moon) touch the Earth at day t? */
export function solarEclipseAt(spec: SceneSpec, t: number): boolean {
  const p = positions(spec, t)
  const earth = spec.bodies.find((b) => b.id === 'earth')!
  const moon = spec.bodies.find((b) => b.id === 'moon')!
  const { miss, along } = rayMiss(p.sun, p.moon, p.earth)
  const moonAlong = rayMiss(p.sun, p.moon, p.moon).along
  if (along <= moonAlong) return false // Moon must be between Sun and Earth
  const shadowRadius = moon.radius // parallel sunlight, exactly as the renderer's directional light draws the shadow
  return miss < earth.radius + shadowRadius
}

/** How many separate times in the year the Moon's shadow touches the Earth. */
export function eclipsesPerYear(spec: SceneSpec, step = 0.05): number {
  let count = 0
  let inside = false
  for (let t = spec.time.startDay; t <= spec.time.endDay; t += step) {
    const now = solarEclipseAt(spec, t)
    if (now && !inside) count++
    inside = now
  }
  return count
}

const resolvers = {
  'eclipses-per-year': (spec: SceneSpec) => {
    const n = eclipsesPerYear(spec)
    return n === 0 ? 'never' : n <= 6 ? 'few' : 'every-month'
  },
}
export const resolverOutputs: Record<keyof typeof resolvers, string[]> = { 'eclipses-per-year': ['never', 'few', 'every-month'] }

/** The option id a child should have observed, from the spec's fixed answer or by computing it from the spec. */
export function trueAnswer(spec: SceneSpec, p: Prediction): string {
  if (p.answer) return p.answer
  if (p.resolver) return resolvers[p.resolver](spec)
  throw new Error(`prediction ${p.id} has neither answer nor resolver`)
}
