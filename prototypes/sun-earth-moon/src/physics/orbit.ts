// Pure maths for the scene. No I/O, no three.js. Units: days for time, scene units for distance.
// Every number the child sees comes from here, never from a prompt (CLAUDE.md: code computes, a model only writes words).

export type Vec3 = [number, number, number]

export interface Ellipse {
  a: number // semi-major axis, scene units
  e: number // eccentricity, 0 = circle
  periodDays: number
  inclinationDeg?: number // tilt of the orbit plane about the line of nodes
  nodeDeg?: number // where the line of nodes points, measured about the up axis
  phaseDeg?: number // mean anomaly at t = 0 (0 = at perihelion)
}

export const TAU = Math.PI * 2
export const rad = (deg: number): number => (deg * Math.PI) / 180

/** Kepler's equation M = E − e·sin E, solved for E by Newton's method. */
export function eccentricAnomaly(M: number, e: number): number {
  let E = e < 0.8 ? M : Math.PI
  for (let i = 0; i < 40; i++) {
    const d = (E - e * Math.sin(E) - M) / (1 - e * Math.cos(E))
    E -= d
    if (Math.abs(d) < 1e-13) break
  }
  return E
}

/** True anomaly ν and distance r from the focus at time t. The attractor sits at the focus (origin). */
export function anomaly(o: Ellipse, t: number): { nu: number; r: number } {
  const M = (((TAU * t) / o.periodDays + rad(o.phaseDeg ?? 0)) % TAU + TAU) % TAU
  const E = eccentricAnomaly(M, o.e)
  const nu = 2 * Math.atan2(Math.sqrt(1 + o.e) * Math.sin(E / 2), Math.sqrt(1 - o.e) * Math.cos(E / 2))
  const r = (o.a * (1 - o.e * o.e)) / (1 + o.e * Math.cos(nu))
  return { nu, r }
}

/** Position relative to the focus. The orbit lies in the x–z plane before tilting; y is up. */
export function orbitPosition(o: Ellipse, t: number): Vec3 {
  const { nu, r } = anomaly(o, t)
  const x = r * Math.cos(nu)
  const z = r * Math.sin(nu)
  const i = rad(o.inclinationDeg ?? 0)
  const n = rad(o.nodeDeg ?? 0)
  // tilt about the x axis (the line of nodes), then turn the whole orbit about y so the nodes point along nodeDeg
  const py = z * Math.sin(i)
  const pz = z * Math.cos(i)
  const c = Math.cos(n)
  const s = Math.sin(n)
  return [x * c + pz * s, py, -x * s + pz * c]
}

export const add = (u: Vec3, v: Vec3): Vec3 => [u[0] + v[0], u[1] + v[1], u[2] + v[2]]
export const sub = (u: Vec3, v: Vec3): Vec3 => [u[0] - v[0], u[1] - v[1], u[2] - v[2]]
export const dot = (u: Vec3, v: Vec3): number => u[0] * v[0] + u[1] * v[1] + u[2] * v[2]
export const length = (u: Vec3): number => Math.sqrt(dot(u, u))
export const scale = (u: Vec3, k: number): Vec3 => [u[0] * k, u[1] * k, u[2] * k]
export const normalize = (u: Vec3): Vec3 => scale(u, 1 / length(u))
export function angleBetween(u: Vec3, v: Vec3): number {
  const c = dot(u, v) / (length(u) * length(v))
  return Math.acos(Math.max(-1, Math.min(1, c)))
}

/** The spin of a body that always shows the same face to `target`: the angle about y that turns +z towards it. */
export function facingAngle(self: Vec3, target: Vec3): number {
  const d = sub(target, self)
  return Math.atan2(d[0], d[2])
}

/** Which way +z points after turning `angle` about y (what `facingAngle` makes face the target). */
export const facingDirection = (angle: number): Vec3 => [Math.sin(angle), 0, Math.cos(angle)]

/** A spin axis tilted from straight up by `tiltDeg`, about the z axis, fixed in space all year. */
export function tiltedAxis(tiltDeg: number): Vec3 {
  const t = rad(tiltDeg)
  return [-Math.sin(t), Math.cos(t), 0]
}

/** Shortest distance from point p to the ray from `from` through `through`, and how far along the ray the foot lies. */
export function rayMiss(from: Vec3, through: Vec3, p: Vec3): { miss: number; along: number } {
  const dir = normalize(sub(through, from))
  const rel = sub(p, from)
  const along = dot(rel, dir)
  const foot = add(from, scale(dir, along))
  return { miss: length(sub(p, foot)), along }
}

/**
 * Find where f is smallest or largest on [t0, t1]: a grid, then golden-section refinement on the chosen bracket.
 * `which` 'global' takes the best grid point; 'first' takes the first interior turning point in time.
 */
export function findExtremum(
  f: (t: number) => number,
  t0: number,
  t1: number,
  kind: 'min' | 'max',
  which: 'first' | 'global',
  step = 0.25,
): number {
  const sign = kind === 'min' ? 1 : -1
  const g = (t: number) => sign * f(t)
  const n = Math.max(2, Math.ceil((t1 - t0) / step))
  const ts: number[] = []
  const vs: number[] = []
  for (let k = 0; k <= n; k++) {
    const t = t0 + ((t1 - t0) * k) / n
    ts.push(t)
    vs.push(g(t))
  }
  let i = -1
  if (which === 'global') {
    i = vs.indexOf(Math.min(...vs))
  } else {
    for (let k = 1; k < n; k++) if (vs[k] <= vs[k - 1] && vs[k] <= vs[k + 1]) { i = k; break }
    if (i < 0) i = vs.indexOf(Math.min(...vs))
  }
  let lo = ts[Math.max(0, i - 1)]
  let hi = ts[Math.min(n, i + 1)]
  const phi = (Math.sqrt(5) - 1) / 2
  let c = hi - phi * (hi - lo)
  let d = lo + phi * (hi - lo)
  for (let k = 0; k < 60; k++) {
    if (g(c) < g(d)) hi = d
    else lo = c
    c = hi - phi * (hi - lo)
    d = lo + phi * (hi - lo)
  }
  return (lo + hi) / 2
}
