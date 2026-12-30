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
/** `deckenstaerke` ends at the underside of the slab; insulation below a ground slab is extra. */
const downToSlab = (layers: BuildUp['schichten']) => total(layers.slice(0, layers.findLastIndex((l) => l.rohbau) + 1 || layers.length))
const tooThick = (storey: Storey, layers: BuildUp['schichten']) => downToSlab(layers) > storey.deckenstaerke + EPS

function shellHeight(storey: Storey, layers: BuildUp['schichten']): { shell: number | null; reason: string | null } {
  if (tooThick(storey, layers)) return { shell: null, reason: labels.tooThick }
  const slab = layers.findIndex((l) => l.rohbau)
  if (slab < 0) return { shell: null, reason: labels.noSlab }
  return { shell: storey.hoehe_ok - total(layers.slice(0, slab)), reason: null }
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

/** What is wrong or doubtful about the build-ups that rooms use. */
export function floorHints(house: House): string[] {
  const used = (b: BuildUp, storeys: Storey[]) => storeys.some((g) => g.raeume.some((r) => r.bodenaufbau === b.id))
  const thick = house.geschosse.flatMap((storey) =>
    house.bodenaufbauten
      .filter((b) => used(b, [storey]) && tooThick(storey, b.schichten))
      .map((b) => labels.thicker(storey.name, b.name, exact(downToSlab(b.schichten)), exact(storey.deckenstaerke))),
  )
  const doubtful = house.bodenaufbauten
    .filter((b) => used(b, house.geschosse))
    .flatMap(({ name, schichten }) => {
      if (!schichten.some((l) => l.rohbau)) return [labels.slabMissing(name)]
      return schichten[0]!.rohbau && schichten.some((l) => !l.rohbau) ? [labels.slabOnTop(name)] : []
    })
  return [...thick, ...doubtful]
}
