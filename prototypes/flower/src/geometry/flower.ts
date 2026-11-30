// Pure geometry: a Variant in, mesh placements out. No I/O, no three.js. The renderer (scene/Flower.tsx) draws
// each placement as the shape it names; the revise game and hotspots work on placement.part ids.
import type { Variant, Whorl } from '../spec/types'

export type Vec3 = [number, number, number]
export type Shape = 'blade' | 'cylinder' | 'sphere' | 'ellipsoid'

export interface Placement {
  id: string // unique mesh key
  part: string // vocabulary id
  shape: Shape
  position: Vec3
  rotation: Vec3 // Euler, order YXZ: [tilt from the axis, turn about the axis, 0]
  scale: Vec3 // blade: [half width, half length, thickness]; cylinder: [radius, length, radius]; sphere/ellipsoid: radii
  color: string
  opacity: number
}

const TAU = Math.PI * 2
const rad = (d: number) => (d * Math.PI) / 180

/** Unit vector leaning tiltRad from +y, turned theta about +y. */
function lean(tilt: number, theta: number): Vec3 {
  return [Math.sin(tilt) * Math.cos(theta), Math.cos(tilt), Math.sin(tilt) * Math.sin(theta)]
}
/** Euler (YXZ) that turns +y onto lean(tilt, theta). */
const face = (tilt: number, theta: number): Vec3 => [tilt, Math.PI / 2 - theta, 0]
const add = (a: Vec3, b: Vec3, k = 1): Vec3 => [a[0] + b[0] * k, a[1] + b[1] * k, a[2] + b[2] * k]
/** Push a point away from the axis (and optionally down) by k. Points on the axis stay. */
function outward(p: Vec3, k: number, down = 0): Vec3 {
  const r = Math.hypot(p[0], p[2])
  if (r < 1e-9) return [p[0], p[1] - down, p[2]]
  return [p[0] + (p[0] / r) * k, p[1] - down, p[2] + (p[2] / r) * k]
}

function whorl(w: Whorl, idx: number, v: Variant, explode: number): Placement[] {
  const out: Placement[] = []
  const tilt = rad(w.tiltDeg)
  const base = v.receptacle.radius * 0.8
  for (let k = 0; k < w.count; k++) {
    const theta = rad(w.phaseDeg ?? 0) + (TAU * k) / w.count
    const d = lean(tilt, theta)
    const attach: Vec3 = [Math.cos(theta) * base, w.height, Math.sin(theta) * base]
    const centre = add(attach, d, w.length / 2)
    out.push({
      id: `${w.part}-${idx}-${k}`,
      part: w.part,
      shape: 'blade',
      position: outward(centre, explode * (0.8 + w.length * 0.4), explode * 0.25),
      rotation: face(tilt, theta),
      scale: [w.width / 2, w.length / 2, Math.max(0.03, w.width * 0.08)],
      color: w.color,
      opacity: 1,
    })
  }
  return out
}

function stamens(v: Variant, explode: number): Placement[] {
  const s = v.stamens
  if (!s) return []
  const out: Placement[] = []
  const top = v.pistil?.ovaryBelow ? 0 : 0 // stamens stand on the receptacle top in both cases
  if (s.arrangement === 'column') {
    out.push({
      id: 'filament-0', part: 'filament', shape: 'cylinder',
      position: [0, top + s.filamentLength / 2, 0], rotation: [0, 0, 0],
      scale: [s.ringRadius, s.filamentLength, s.ringRadius], color: s.filamentColor, opacity: 1,
    })
    for (let k = 0; k < s.count; k++) {
      const theta = k * 2.399963 // golden angle: anthers spiral up the column
      const h = top + s.filamentLength * (0.5 + (0.45 * k) / Math.max(1, s.count - 1))
      const r = s.ringRadius + s.antherLength * 0.45
      const p: Vec3 = [Math.cos(theta) * r, h, Math.sin(theta) * r]
      out.push({
        id: `anther-${k}`, part: 'anther', shape: 'ellipsoid',
        position: outward(p, explode * 0.7), rotation: face(Math.PI / 2, theta),
        scale: [s.antherLength * 0.3, s.antherLength / 2, s.antherLength * 0.3], color: s.antherColor, opacity: 1,
      })
    }
    return out
  }
  const tilt = rad(s.spreadDeg)
  for (let k = 0; k < s.count; k++) {
    const theta = (TAU * k) / s.count + TAU / (2 * s.count)
    const d = lean(tilt, theta)
    const foot: Vec3 = [Math.cos(theta) * s.ringRadius, top, Math.sin(theta) * s.ringRadius]
    const shift = explode * 0.9
    out.push({
      id: `filament-${k}`, part: 'filament', shape: 'cylinder',
      position: outward(add(foot, d, s.filamentLength / 2), shift), rotation: face(tilt, theta),
      scale: [s.filamentRadius, s.filamentLength, s.filamentRadius], color: s.filamentColor, opacity: 1,
    })
    out.push({
      id: `anther-${k}`, part: 'anther', shape: 'ellipsoid',
      position: outward(add(foot, d, s.filamentLength + s.antherLength / 2), shift), rotation: face(tilt, theta),
      scale: [s.antherLength * 0.3, s.antherLength / 2, s.antherLength * 0.3], color: s.antherColor, opacity: 1,
    })
  }
  return out
}

function pistils(v: Variant, explode: number): Placement[] {
  const p = v.pistil
  if (!p) return []
  const out: Placement[] = []
  const ry = p.ovaryHeight / 2
  for (let k = 0; k < p.count; k++) {
    const theta = (TAU * k) / p.count
    const foot: Vec3 = p.count > 1 ? [Math.cos(theta) * p.ringRadius, 0, Math.sin(theta) * p.ringRadius] : [0, 0, 0]
    const shift = p.count > 1 ? explode * 0.6 : 0
    const ovaryCentre: Vec3 = p.ovaryBelow ? add(foot, [0, -v.receptacle.height - ry, 0]) : add(foot, [0, ry * 0.9, 0])
    out.push({
      id: `ovary-${k}`, part: 'ovary', shape: 'ellipsoid',
      position: outward(ovaryCentre, shift), rotation: [0, 0, 0],
      scale: [p.ovaryRadius, ry, p.ovaryRadius], color: p.ovaryColor, opacity: 1 - 0.8 * explode, // opens to show the ovules
    })
    for (let j = 0; j < p.ovuleCount; j++) {
      const phi = (TAU * j) / p.ovuleCount
      const rr = p.ovaryRadius * 0.5
      const o = add(ovaryCentre, [Math.cos(phi) * rr, 0, Math.sin(phi) * rr])
      out.push({
        id: `ovule-${k}-${j}`, part: 'ovule', shape: 'sphere',
        position: outward(o, shift), rotation: [0, 0, 0],
        scale: [p.ovaryRadius * 0.18, p.ovaryRadius * 0.22, p.ovaryRadius * 0.18], color: p.ovuleColor, opacity: 1,
      })
    }
    const styleFoot: Vec3 = p.ovaryBelow ? foot : add(foot, [0, ry * 1.8, 0])
    const lift = explode * 0.35
    out.push({
      id: `style-${k}`, part: 'style', shape: 'cylinder',
      position: outward(add(styleFoot, [0, p.styleLength / 2 + lift, 0]), shift), rotation: [0, 0, 0],
      scale: [p.styleRadius, p.styleLength, p.styleRadius], color: p.styleColor, opacity: 1,
    })
    const tip = add(styleFoot, [0, p.styleLength + lift * 2 + p.stigmaRadius * 0.6, 0])
    for (let l = 0; l < p.stigmaLobes; l++) {
      const psi = (TAU * l) / p.stigmaLobes
      const spread = p.stigmaLobes > 1 ? p.stigmaRadius * (1.1 + explode) : 0
      out.push({
        id: `stigma-${k}-${l}`, part: 'stigma', shape: 'sphere',
        position: outward(add(tip, [Math.cos(psi) * spread, 0, Math.sin(psi) * spread]), shift), rotation: [0, 0, 0],
        scale: [p.stigmaRadius, p.stigmaRadius, p.stigmaRadius], color: p.stigmaColor, opacity: 1,
      })
    }
  }
  return out
}

/** Every mesh of a variant. explode 0 = whole flower, 1 = parts pulled apart so the inside shows. */
export function layout(v: Variant, explode: number): Placement[] {
  const e = Math.min(1, Math.max(0, explode))
  const below = v.pistil?.ovaryBelow ? v.pistil.ovaryHeight : 0
  const stemTop = -v.receptacle.height - below
  return [
    {
      id: 'receptacle', part: 'receptacle', shape: 'cylinder',
      position: [0, -v.receptacle.height / 2, 0], rotation: [0, 0, 0],
      scale: [v.receptacle.radius, v.receptacle.height, v.receptacle.radius], color: v.receptacle.color, opacity: 1,
    },
    {
      id: 'stem', part: 'stem', shape: 'cylinder',
      position: [0, stemTop - v.stem.length / 2, 0], rotation: [0, 0, 0],
      scale: [v.stem.radius, v.stem.length, v.stem.radius], color: v.stem.color, opacity: 1,
    },
    ...v.whorls.flatMap((w, i) => whorl(w, i, v, e)),
    ...stamens(v, e),
    ...pistils(v, e),
  ]
}

/** Part ids a variant actually has: every mesh part, plus the groups (stamen, pistil) any of them belong to. */
export function presentParts(v: Variant, partOf: Record<string, string | undefined>): Set<string> {
  const s = new Set<string>()
  for (const p of layout(v, 0)) {
    s.add(p.part)
    const g = partOf[p.part]
    if (g) s.add(g)
  }
  return s
}

/** How many of a part this flower shows (petals in all whorls, anthers, ovules…). */
export const countOf = (v: Variant, part: string) => layout(v, 0).filter((p) => p.part === part).length

export const petalCount = (v: Variant) => v.whorls.filter((w) => w.part === 'petal').reduce((n, w) => n + w.count, 0)
