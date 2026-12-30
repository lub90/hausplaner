import type { House, Storey } from './schema.ts'
import { exact, texts } from './texts.ts'

// Finished and shell heights of the floors. Heights in haus.json always mean the finished floor.

const labels = texts.floors
/** Sums of decimals are never exact. */
const EPS = 0.0005

type BuildUp = House['bodenaufbauten'][number]

export interface FloorLevel {
  /** The room. */
  id: string
  name: string
  /** Name of the build-up. */
  floor: string | null
  /** From top to bottom. */
  layers: BuildUp['schichten']
  /** All layers together. */
  thickness: number | null
  /** Above the finished ground floor. */
  finished: number
  /** Top of the raw slab above the finished ground floor; null: unknown. */
  shell: number | null
  reason: string | null
}

const total = (layers: BuildUp['schichten']) => layers.reduce((all, l) => all + l.dicke, 0)
const buildUpOf = (house: House, id: string | undefined) => house.bodenaufbauten.find((b) => b.id === id)
const tooThick = (storey: Storey, layers: BuildUp['schichten']) => total(layers) > storey.deckenstaerke + EPS

function shellHeight(storey: Storey, layers: BuildUp['schichten']): { shell: number | null; reason: string | null } {
  if (tooThick(storey, layers)) return { shell: null, reason: labels.tooThick }
  const slab = layers.findIndex((l) => l.rohbau)
  if (slab < 0 && total(layers) > storey.deckenstaerke - EPS) return { shell: null, reason: labels.noSlab }
  return { shell: storey.hoehe_ok - total(slab < 0 ? layers : layers.slice(0, slab)), reason: null }
}

export function floorLevels(house: House): { id: string; name: string; rooms: FloorLevel[] }[] {
  return house.geschosse.map((storey) => ({
    id: storey.id,
    name: storey.name,
    rooms: storey.raeume.map((room) => {
      const floor = buildUpOf(house, room.bodenaufbau)
      const base = { id: room.id, name: room.name, finished: storey.hoehe_ok }
      if (!floor) return { ...base, floor: null, layers: [], thickness: null, shell: null, reason: labels.noFloor }
      return { ...base, floor: floor.name, layers: floor.schichten, thickness: total(floor.schichten), ...shellHeight(storey, floor.schichten) }
    }),
  }))
}

/** Build-ups that do not fit into the floor of a storey that uses them. */
export function thickFloors(house: House): string[] {
  return house.geschosse.flatMap((storey) =>
    house.bodenaufbauten
      .filter((b) => storey.raeume.some((r) => r.bodenaufbau === b.id) && tooThick(storey, b.schichten))
      .map((b) => labels.thicker(storey.name, b.name, exact(total(b.schichten)), exact(storey.deckenstaerke))),
  )
}
