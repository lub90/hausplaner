import { areaInside, areaOutside, areaWithout, unionArea } from './area.ts'
import { flights, stairAreas, stairwells, storeyAbove, wallStrips } from './house.ts'
import { bounds, signedArea, type Vec2 } from './plane.ts'
import { roofZone } from './roof.ts'
import type { House, Storey, Terrace } from './schema.ts'
import { format, texts } from './texts.ts'

// Floor and living area as in the Wohnflächenverordnung (docs/projektformat.md).

const labels = texts.areas
/** Rounding and slips up to a page of paper. */
const SLIP = 0.05
/** Clear height from which a floor counts fully, and by half. */
const [HIGH, HALF] = [2, 1]
/** Parts of a storey without a room that are worth a note. */
const LEFT_OVER = 0.5
const SHARES = { voll: 1, halb: 0.5, keine: 0 } as const

export interface RoomArea {
  id: string
  name: string
  floor: number
  /** Null: unclear. */
  living: number | null
  /** Floor under less than 2 m clear height; null: unknown. */
  low: number | null
  /** Why `low` is unknown, also for rooms that are no living area. */
  lowReason: string | null
  /** How much of the room counts at full height. */
  share: number
  reason: string | null
}

export interface StoreyAreas {
  id: string
  name: string
  rooms: RoomArea[]
  floor: number | null
  living: number | null
  /** Why something is unclear. */
  reasons: string[]
  notes: string[]
}

export interface HouseAreas {
  storeys: StoreyAreas[]
  terraces: { id: string; name: string; area: number; living: number | null; reason: string | null }[]
  /** Seen from above, all storeys united. */
  footprint: number
  floor: number | null
  living: number | null
  reasons: string[]
}

const sum = (values: (number | null)[]) => values.reduce((all, v) => (all === null || v === null ? null : all + v), 0 as number | null)

/** Where the clear height is at least `height`: everywhere, nowhere or inside outlines; null when unknown. */
function zone(house: House, storey: Storey, height: number): 'all' | 'none' | Vec2[][] | null {
  const above = storeyAbove(house, storey)
  if (above) return above.hoehe_ok - above.deckenstaerke - storey.hoehe_ok >= height - 1e-9 ? 'all' : 'none'
  return roofZone(house, storey.hoehe_ok + height)
}

/** Only the outlines whose surrounding rectangle meets that of the first; the others cannot cut it. */
function near(first: Vec2[], outlines: Vec2[][]): Vec2[][] {
  const a = bounds(first)
  return outlines.filter((outline) => {
    const b = bounds(outline)
    return a.minX < b.maxX && b.minX < a.maxX && a.minY < b.maxY && b.minY < a.maxY
  })
}

function storeyAreas(house: House, storey: Storey): StoreyAreas {
  const stairs = storey.treppen.filter((t) => flights(t).reduce((all, f) => all + f.steigungen, 0) > 3).flatMap(stairAreas)
  const cuts = [...wallStrips(house, storey), ...stairs, ...stairwells(house, storey)]
  const [high, half] = [zone(house, storey, HIGH), zone(house, storey, HALF)]
  const ceiling = storeyAbove(house, storey)?.umriss

  const rooms = storey.raeume.map((room): RoomArea => {
    const own = near(room.umriss, cuts)
    const within = (where: 'all' | 'none' | Vec2[][]) => (where === 'none' ? 0 : areaWithout([room.umriss], own, where === 'all' ? undefined : where))
    const share = SHARES[room.wohnflaeche]
    const floor = within('all')
    // What reaches out of its own storey is reported there.
    const open = ceiling !== undefined && areaOutside([room.umriss], ceiling) - areaOutside([room.umriss], storey.umriss) > SLIP
    const base = { id: room.id, name: room.name, floor, share }
    if (high === null || half === null || open) {
      const reason = open ? labels.noCeiling(room.name) : labels.noRoof(room.name)
      return { ...base, low: null, lowReason: reason, living: share === 0 ? 0 : null, reason: share === 0 ? null : reason }
    }
    const measured = { ...base, low: floor - within(high), lowReason: null }
    if (share === 0) return { ...measured, living: 0, reason: null }
    return { ...measured, living: share * ((within(high) + within(half)) / 2), reason: null }
  })

  const outlines = storey.raeume.map((r) => r.umriss)
  const twice = rooms.reduce((all, r) => all + r.floor, 0) - (outlines.length ? areaWithout(outlines, cuts) : 0)
  const wrong = [
    ...(rooms.length ? [] : [labels.noRooms(storey.name)]),
    ...(twice > SLIP ? [labels.overlap(storey.name)] : []),
    ...(outlines.length && areaOutside(outlines, storey.umriss) > SLIP ? [labels.outside(storey.name)] : []),
  ]
  const left = Math.abs(signedArea(storey.umriss)) - areaInside([...outlines, ...cuts], storey.umriss)
  return {
    id: storey.id,
    name: storey.name,
    rooms,
    floor: wrong.length ? null : sum(rooms.map((r) => r.floor)),
    living: wrong.length ? null : sum(rooms.map((r) => r.living)),
    reasons: [...wrong, ...rooms.flatMap((r) => r.reason ?? [])],
    notes: rooms.length && left > LEFT_OVER ? [labels.left(storey.name, format(left))] : [],
  }
}

/** Whether a storey, from the underside of its slab to that of the next, takes the room to stand on the terrace. */
function insideHouse(house: House, terrace: Terrace): boolean {
  const { dach, geschosse } = house
  const level = terrace.hoehe_ok
  return geschosse.some((storey) => {
    const next = storeyAbove(house, storey)
    // A terrace may lie on a flat roof.
    const flat = dach?.form === 'flachdach' && dach.geschoss === storey.id ? storey.hoehe_ok + dach.kniestock : Infinity
    const top = next ? next.hoehe_ok - next.deckenstaerke : flat
    if (level >= top || level + HIGH <= storey.hoehe_ok - storey.deckenstaerke) return false
    return areaInside(near(terrace.umriss, [storey.umriss]), terrace.umriss) > SLIP
  })
}

/** Why a terrace that counts must not be added as drawn. */
function terraceReason(house: House, terrace: Terrace): string | null {
  if (insideHouse(house, terrace)) return labels.terraceInside(terrace.name)
  const { terrassen } = house.aussen
  const other = terrassen.find(
    (t) => t !== terrace && t.wohnflaeche && Math.abs(t.hoehe_ok - terrace.hoehe_ok) < HIGH && areaInside(near(terrace.umriss, [t.umriss]), terrace.umriss) > SLIP,
  )
  if (!other) return null
  // The same words from both sides.
  const [a, b] = terrassen.filter((t) => t === terrace || t === other)
  return labels.terracesOverlap(a!.name, b!.name)
}

/** All areas of a house. `terraceShare`: how much of a terrace counts as living area. */
export function livingAreas(house: House, terraceShare: number): HouseAreas {
  const storeys = house.geschosse.map((storey) => storeyAreas(house, storey))
  const terraces = house.aussen.terrassen.map((terrace) => {
    const { id, name, umriss, wohnflaeche } = terrace
    const area = Math.abs(signedArea(umriss))
    const reason = wohnflaeche ? terraceReason(house, terrace) : null
    return { id, name, area, living: reason ? null : wohnflaeche ? area * terraceShare : 0, reason }
  })
  return {
    storeys,
    terraces,
    footprint: unionArea(house.geschosse.map((g) => g.umriss)),
    floor: sum(storeys.map((s) => s.floor)),
    living: sum([...storeys.map((s) => s.living), ...terraces.map((t) => t.living)]),
    reasons: [...storeys.flatMap((s) => s.reasons), ...new Set(terraces.flatMap((t) => t.reason ?? []))],
  }
}

export const areaText = (value: number | null) => (value === null ? texts.outcomes.unklar : `${format(value)} m²`)

export interface AreaChange {
  title: string
  before: string
  after: string
}

/** Areas that differ between two houses. */
export function compareAreas(before: HouseAreas, after: HouseAreas): AreaChange[] {
  const lines = (all: HouseAreas) => {
    const result = new Map<string, { title: string; text: string }>()
    const add = (key: string, name: string, floor: number | null, living: number | null, label = labels.floor) => {
      result.set(`${key}/living`, { title: `${labels.living} ${name}`, text: areaText(living) })
      result.set(`${key}/floor`, { title: `${label} ${name}`, text: areaText(floor) })
    }
    result.set('footprint', { title: labels.footprint, text: areaText(all.footprint) })
    add('house', labels.house, all.floor, all.living)
    for (const s of all.storeys) {
      add(`storey/${s.id}`, s.name, s.floor, s.living)
      for (const r of s.rooms) add(`room/${r.id}`, `${r.name} (${r.id})`, r.floor, r.living)
    }
    for (const t of all.terraces) add(`terrace/${t.id}`, `${t.name} (${t.id})`, t.area, t.living, labels.area)
    return result
  }
  const [was, now] = [lines(before), lines(after)]
  return [...new Set([...now.keys(), ...was.keys()])].flatMap((key) => {
    const [a, b] = [was.get(key), now.get(key)]
    if (a?.text === b?.text) return []
    return [{ title: (b ?? a)!.title, before: a?.text ?? labels.added, after: b?.text ?? labels.removed }]
  })
}
