// The scene spec: everything a scene IS, as data. The renderer draws any valid spec; a builder never free-codes a scene.
// A model may write a file of this shape; validate() (spec/validate.ts) decides whether it is usable.
import type { Ellipse } from '../physics/orbit'

export type CameraMode = 'system' | 'earth' | 'moon' | 'from-earth'

export interface Body {
  id: string
  name: string
  radius: number
  color: string // data, not a style: the renderer paints the mesh with it
  emissive?: boolean // shines (the Sun): it is the light source and casts no shadow
  spinPerDay?: number // turns about its own axis per day
  axialTiltDeg?: number
  orbit?: Ellipse & { around: string } // body id it goes around; absent = fixed at the origin
  tidallyLockedTo?: string // body id it always shows the same face to
  faceMark?: boolean // draw a dark mark on the +z face so the child can see which side faces where
}

export interface Hotspot {
  body: string
  title: string
  does: string // one plain line: what it does
  notice: string[] // questions, not facts: what to look for
}

export type Measure = 'sun-earth-moon-angle' | 'axis-sun-alignment'
export type Find = 'first-min' | 'first-max' | 'global-min' | 'global-max'

export interface Preset {
  id: string
  label: string
  of: Measure
  find: Find
  camera?: CameraMode
}

export type Resolver = 'eclipses-per-year'

export interface Prediction {
  id: string
  ask: string
  options: { id: string; text: string }[]
  answer?: string // option id, when the answer is a fixed fact of the geometry
  resolver?: Resolver // or the code works it out from this very spec (exactly one of answer / resolver)
}

export interface Exaggeration {
  what: string
  shown: string
  real: string
  why: string
}

export interface SceneSpec {
  id: string
  title: string
  explores: string
  time: { startDay: number; endDay: number; unit: 'days' }
  bodies: Body[]
  hotspots: Hotspot[]
  presets: Preset[]
  predictions: Prediction[]
  notice: string[] // prompts shown while exploring
  explain: { ask: string }
  exaggerations: Exaggeration[]
  wordBudget: { popup: number; prompt: number }
  palette: { space: string; axis: string } // scene art colours, data like the bodies' colours
}
