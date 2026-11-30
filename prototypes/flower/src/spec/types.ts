// The flower spec: everything a flower resource IS, as data. One renderer draws any valid spec; a model may write a
// file of this shape and validate() (spec/validate.ts) decides whether it is usable. Geometry comes from
// geometry/flower.ts, which turns a Variant into mesh placements with pure maths.

/** One ring of blades (petals, sepals, bracts) around the flower's axis. */
export interface Whorl {
  part: string // vocabulary id: petal | sepal | bract
  count: number
  length: number
  width: number
  tiltDeg: number // from the axis: 0 points straight up, 90 lies flat
  height: number // where on the receptacle the ring attaches (0 = top)
  phaseDeg?: number // turn the ring so two whorls alternate
  color: string // data, not a style: the renderer paints the mesh with it
}

export interface Stamens {
  count: number
  arrangement: 'ring' | 'column' // separate filaments in a ring, or one fused column with anthers along it
  filamentLength: number
  filamentRadius: number
  ringRadius: number // ring: distance from the axis; column: the column's radius
  spreadDeg: number // ring: lean outwards from the axis
  antherLength: number
  filamentColor: string
  antherColor: string
}

export interface Pistil {
  count: number // 1, or many separate pistils on one receptacle (lotus)
  ringRadius: number // only when count > 1
  ovaryRadius: number
  ovaryHeight: number
  ovaryBelow: boolean // the ovary swells under the petals (pumpkin) instead of sitting inside them
  ovuleCount: number
  styleLength: number
  styleRadius: number
  stigmaRadius: number
  stigmaLobes: number // 1 = a single knob
  ovaryColor: string
  ovuleColor: string
  styleColor: string
  stigmaColor: string
}

export interface Variant {
  id: string
  name: string
  habitat: { name: string; wash: string } // the background colour wash stands in for a habitat photo
  receptacle: { radius: number; height: number; color: string }
  stem: { length: number; radius: number; color: string }
  whorls: Whorl[]
  stamens?: Stamens // absent = this flower makes no pollen
  pistil?: Pistil // absent = this flower makes no seeds
  absent: string[] // vocabulary ids this flower lacks, said out loud; validate() checks it agrees with the blocks above
}

/** A part the child can hover, click and be asked about. Leaves are meshes; a group (stamen, pistil) is named via partOf. */
export interface Part {
  id: string
  name: string
  does: string // one plain line: what it does
  notice: string[] // questions, not facts: what to look for
  partOf?: string // anther and filament are parts of the stamen; stigma, style, ovary, ovule of the pistil
}

export type Resolver = 'all-have-both' | 'most-petals'

export interface Prediction {
  id: string
  ask: string
  options: { id: string; text: string }[]
  answer?: string // option id, when the answer is a fixed fact
  resolver?: Resolver // or the code works it out from this very spec (exactly one of answer / resolver)
}

export interface Exaggeration {
  what: string
  shown: string
  real: string
  why: string
}

export interface FlowerSpec {
  id: string
  title: string
  explores: string
  parts: Part[]
  variants: Variant[]
  defaultVariant: string
  predictions: Prediction[]
  notice: string[] // prompts shown while exploring
  revise: { parts: string[]; rounds: number; seconds: number } // which parts the game may ask for; code filters to the ones present
  explain: { ask: string }
  exaggerations: Exaggeration[]
  wordBudget: { popup: number; prompt: number }
  palette: { highlight: string; light: string } // scene art colours, data like the parts' colours: hover tint, lamp
  zoomOut: { label: string; note: string } // the stub button to the ecosystem resource
}
