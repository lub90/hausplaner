import { widestPlace } from './area.ts'
import { stairwells, storeyAbove, wallHeight, wallStrips } from './house.ts'
import { contains, signedArea, strip, type Vec2 } from './plane.ts'
import type { House, Lamp, Storey } from './schema.ts'
import { texts } from './texts.ts'

/** Usual width, depth and height in metres; `rest` is the lower edge above the floor, `cord` the distance from the ceiling. */
const USUAL: Record<Lamp['art'], { width: number; depth: number; height: number } & ({ rest: number } | { cord: number })> = {
  decke: { width: 0.4, depth: 0.4, height: 0.1, cord: 0 },
  pendel: { width: 0.4, depth: 0.4, height: 0.25, cord: 0.6 },
  spot: { width: 0.1, depth: 0.1, height: 0.02, cord: 0 },
  wand: { width: 0.2, depth: 0.12, height: 0.25, rest: 1.7 },
  stehlampe: { width: 0.4, depth: 0.4, height: 1.6, rest: 0 },
  tischlampe: { width: 0.25, depth: 0.25, height: 0.45, rest: 0.75 },
}
/** Brightness of an assumed lamp for each square metre, and its colour. */
export const LUMENS = 150
const KELVIN = 3000
const ROD = 0.02
const GAP = 0.005

export interface LampPart {
  width: number
  depth: number
  /** Above the floor. */
  bottom: number
  top: number
  round: boolean
  /** Whether light comes out of it. */
  shines: boolean
  /** Cord or rod up to the ceiling; not part of the size. */
  rod: boolean
}

export interface PlacedLamp {
  lamp: Lamp
  storey: Storey
  /** The room it is assumed for; missing for lamps of the project. */
  room?: string
  /** Middle seen from above. */
  at: Vec2
  outline: Vec2[]
  bottom: number
  top: number
  /** Clear height at its lowest place. */
  free: number
  parts: LampPart[]
}

/** Width, depth and height, with usual ones where the project has none. */
export function lampSize({ art, breite, hoehe }: Lamp): { width: number; depth: number; height: number } {
  const usual = USUAL[art]
  const width = breite ?? usual.width
  return { width, depth: art === 'wand' ? Math.min(width, usual.depth) : width, height: hoehe ?? usual.height }
}

/** Whether it belongs to the ceiling. */
export const hangs = ({ art }: Lamp) => 'cord' in USUAL[art]

export function placeLamp(house: House, storey: Storey, lamp: Lamp): PlacedLamp {
  const { width, depth, height } = lampSize(lamp)
  const turn = (lamp.drehung * Math.PI) / 180
  const [c, s] = [Math.cos(turn), Math.sin(turn)]
  const forward = lamp.art === 'wand' ? depth / 2 : 0
  const at: Vec2 = [lamp.ort[0] + forward * s, lamp.ort[1] - forward * c]
  const end = (side: number): Vec2 => [at[0] + (side * width * c) / 2, at[1] + (side * width * s) / 2]
  const outline = strip(end(-1), end(1), depth)
  const free = Math.min(...outline.map((p) => wallHeight(house, storey, p)))
  const usual = USUAL[lamp.art]
  const bottom = lamp.unterkante ?? ('rest' in usual ? usual.rest : Math.max(0, free - usual.cord - height))
  const parts = shape(lamp.art, width, depth, bottom, height)
  const ceiling = wallHeight(house, storey, at)
  if (hangs(lamp) && ceiling - bottom - height > GAP) parts.push({ width: ROD, depth: ROD, bottom: bottom + height, top: ceiling, round: false, shines: false, rod: true })
  return { lamp, storey, at, outline, bottom, top: bottom + height, free, parts }
}

function shape(art: Lamp['art'], width: number, depth: number, bottom: number, height: number): LampPart[] {
  const part = (share: number, from: number, to: number, shines: boolean): LampPart =>
    ({ width: width * share, depth: depth * share, bottom: bottom + from * height, top: bottom + to * height, round: art !== 'wand', shines, rod: false })
  if (art !== 'stehlampe' && art !== 'tischlampe') return [part(1, 0, 1, true)]
  // Foot, pole and shade.
  const shade = art === 'stehlampe' ? 0.8 : 0.5
  return [part(0.7, 0, 0.03, false), part(0.08, 0.03, shade, false), part(1, shade, 1, true)]
}

const placed = (house: House, storey: Storey) => storey.lampen.map((lamp) => placeLamp(house, storey, lamp))
const without = (storey: Storey, own: PlacedLamp[]) => storey.raeume.filter((room) => !own.some((l) => contains(room.umriss, l.at)))

/** All lamps, also those assumed for rooms without one. */
export function lampsOf(house: House): PlacedLamp[] {
  return house.geschosse.flatMap((storey) => {
    const own = placed(house, storey)
    const dark = without(storey, own)
    if (!dark.length) return own
    const above = storeyAbove(house, storey)
    const taken = [...wallStrips(house, storey), ...stairwells(house, storey), ...(above ? stairwells(house, above) : [])]
    const assumed = dark.map((room) => {
      const lamp: Lamp = {
        id: room.id, name: room.name, art: 'decke', ort: widestPlace(room.umriss, taken, 0.05).at, drehung: 0, kelvin: KELVIN,
        lumen: Math.round(Math.abs(signedArea(room.umriss)) * LUMENS),
      }
      return { ...placeLamp(house, storey, lamp), room: room.id }
    })
    return [...own, ...assumed]
  })
}

/** Says for which rooms the program assumes a lamp. */
export function lampNotes(house: House): string[] {
  const names = house.geschosse.flatMap((storey) => without(storey, placed(house, storey))).map((room) => room.name)
  return names.length ? [texts.assumedLamps(names, LUMENS, KELVIN)] : []
}
