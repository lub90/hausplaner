import { along, bounds, distance, signedArea, type Vec2 } from './plane.ts'
import type { House } from './schema.ts'
import { format, texts } from './texts.ts'

export interface Field {
  label: string
  /** Null where the part does not exist. */
  before: string | null
  after: string | null
}

export interface Difference {
  kind: string
  id: string
  name: string | null
  storey: string | null
  /** Moved: only the place differs. */
  change: 'added' | 'removed' | 'moved' | 'changed'
  fields: Field[]
}

const labels = texts.compare
const openings = Object.fromEntries(Object.values(labels.openings).map((name) => [name, true]))
/** Everything smaller is the same. */
const EPS = 0.0005

type Value = number | string | number[]
interface Property {
  label: string
  value: Value
  text: string
  /** Says where the part is, not what it is like. */
  place: boolean
  /** Compared, but not worth a line of its own. */
  hidden?: boolean
}

interface Part {
  kind: string
  /** Parts match by group and id; a window that becomes a door stays the same part. */
  group?: string
  id: string
  name: string | null
  storey: string | null
  properties: Property[]
}

const exact = (value: number) => format(value, Math.abs(value * 100 - Math.round(value * 100)) * 0.01 < EPS / 2 ? 2 : 3)
const point = ([x, y]: Vec2) => `(${exact(x)}; ${exact(y)})`

const metres = (label: string, value: number): Property => ({ label, value, text: `${exact(value)} m`, place: false })
const degrees = (label: string, value: number): Property => ({ label, value, text: `${exact(value)}°`, place: false })
const text = (label: string, value: string): Property => ({ label, value, text: value, place: false })
const at = (label: string, value: Vec2): Property => ({ label, value, text: point(value), place: true })

/** Corners relative to the smallest corner, from there counterclockwise. */
function canonical(outline: Vec2[]): number[] {
  const box = bounds(outline)
  const points = (signedArea(outline) < 0 ? outline.toReversed() : outline).map(([x, y]): Vec2 => [x - box.minX, y - box.minY])
  const rank = ([x, y]: Vec2) => Math.round(x / EPS) * 1e7 + Math.round(y / EPS)
  const start = points.reduce((best, p, i) => (rank(p) < rank(points[best]!) ? i : best), 0)
  return [...points.slice(start), ...points.slice(0, start)].flat()
}

function outline(points: Vec2[]): Property[] {
  const box = bounds(points)
  const area = Math.abs(signedArea(points))
  return [
    { label: labels.area, value: area, text: `${format(area)} m²`, place: false },
    { label: labels.size, value: [box.maxX - box.minX, box.maxY - box.minY], text: `${exact(box.maxX - box.minX)} × ${exact(box.maxY - box.minY)} m`, place: false },
    { label: labels.shape, value: canonical(points), text: labels.corners(points.length), place: false, hidden: true },
    at(labels.corner, [box.minX, box.minY]),
  ]
}

function parts(house: House): Part[] {
  const { lage, dach, aussen } = house
  const result: Part[] = [
    {
      kind: labels.house, id: 'lage', name: null, storey: null,
      properties: [
        at(labels.origin, lage.bezugspunkt),
        { ...degrees(labels.turn, lage.drehung), place: true },
        { ...metres(labels.seaLevel, lage.ok_eg_nn), place: true },
      ],
    },
  ]
  for (const storey of house.geschosse) {
    const add = (kind: string, id: string, name: string | null, properties: Property[]) =>
      result.push({ kind, id, name, storey: storey.name, group: kind in openings ? labels.opening : kind, properties: [{ label: labels.storey, value: storey.id, text: storey.name, place: true }, ...properties] })
    result.push({
      kind: labels.storey, id: storey.id, name: storey.name, storey: null,
      properties: [
        text(labels.name, storey.name),
        metres(labels.level, storey.hoehe_ok),
        metres(labels.slab, storey.deckenstaerke),
        ...outline(storey.umriss),
      ],
    })
    for (const wall of storey.waende) {
      // The axis has no direction.
      const [from, to] = [wall.von, wall.bis].sort((a, b) => (Math.abs(a[0] - b[0]) > EPS ? a[0] - b[0] : a[1] - b[1])) as [Vec2, Vec2]
      add(labels.wall, wall.id, null, [
        metres(labels.length, distance(from, to)),
        metres(labels.thickness, wall.staerke),
        text(labels.bearing, wall.tragend),
        at(labels.start, from),
        at(labels.end, to),
      ])
    }
    for (const o of storey.oeffnungen) {
      const wall = storey.waende.find((w) => w.id === o.wand)!
      add(labels.openings[o.art], o.id, null, [
        text(labels.type, labels.openings[o.art]),
        metres(labels.width, o.breite),
        metres(labels.height, o.hoehe),
        metres(labels.sill, o.bruestung),
        at(labels.middle, along(wall.von, wall.bis, (o.abstand + o.breite / 2) / distance(wall.von, wall.bis))),
      ])
    }
    for (const room of storey.raeume) {
      const floor = house.bodenaufbauten.find((b) => b.id === room.bodenaufbau)
      add(labels.room, room.id, room.name, [
        text(labels.name, room.name),
        ...outline(room.umriss),
        text(labels.floor, floor?.name ?? labels.none),
      ])
    }
    for (const stair of storey.treppen) {
      add(labels.stair, stair.id, null, [
        metres(labels.width, stair.breite),
        metres(labels.length, distance(stair.von, stair.bis)),
        { label: labels.steps, value: stair.steigungen, text: String(stair.steigungen), place: false },
        text(labels.leadsTo, house.geschosse.find((g) => g.id === stair.nach)!.name),
        at(labels.foot, stair.von),
        at(labels.head, stair.bis),
      ])
    }
  }
  for (const floor of house.bodenaufbauten) {
    result.push({
      kind: labels.floor, id: floor.id, name: floor.name, storey: null,
      properties: [
        text(labels.name, floor.name),
        text(labels.layers, floor.schichten.map((s) => `${s.material} ${exact(s.dicke)} m`).join(', ')),
      ],
    })
  }
  if (dach) {
    result.push({
      kind: labels.roof, id: dach.id, name: null, storey: null,
      properties: [
        text(labels.form, labels.forms[dach.form]),
        degrees(labels.slope, dach.neigung),
        text(labels.ridge, dach.firstrichtung),
        metres(labels.kneeWall, dach.kniestock),
        metres(labels.overhang, dach.ueberstand),
        metres(labels.thickness, dach.dicke),
        text(labels.covering, dach.deckung ?? labels.none),
      ],
    })
  }
  for (const terrace of aussen.terrassen) {
    result.push({
      kind: labels.terrace, id: terrace.id, name: terrace.name, storey: null,
      properties: [text(labels.name, terrace.name), metres(labels.level, terrace.hoehe_ok), ...outline(terrace.umriss)],
    })
  }
  for (const stair of aussen.treppen) {
    result.push({
      kind: labels.outsideStair, id: stair.id, name: null, storey: null,
      properties: [
        metres(labels.width, stair.breite),
        metres(labels.length, distance(stair.von, stair.bis)),
        { label: labels.steps, value: stair.steigungen, text: String(stair.steigungen), place: false },
        metres(labels.from, stair.hoehe_von),
        metres(labels.to, stair.hoehe_bis),
        at(labels.foot, stair.von),
        at(labels.head, stair.bis),
      ],
    })
  }
  return result
}

function same(a: Value, b: Value): boolean {
  if (typeof a === 'number' && typeof b === 'number') return Math.abs(a - b) < EPS
  if (Array.isArray(a) && Array.isArray(b)) return a.length === b.length && a.every((v, i) => Math.abs(v - b[i]!) < EPS)
  return a === b
}

const visible = (part: Part) => part.properties.filter((p) => !p.hidden && p.label !== labels.storey)

/** What differs from one house to the other. Parts are matched by kind and id. */
export function compareHouses(before: House, after: House): Difference[] {
  const key = (part: Part) => `${part.group ?? part.kind}\0${part.id}`
  const old = new Map(parts(before).map((part) => [key(part), part]))
  const result: Difference[] = []
  for (const part of parts(after)) {
    const { kind, id, name, storey, properties } = part
    const earlier = old.get(key(part))
    old.delete(key(part))
    if (!earlier) {
      const fields = visible(part).map((p) => ({ label: p.label, before: null, after: p.text }))
      result.push({ kind, id, name, storey, change: 'added', fields })
      continue
    }
    // The same group always has the same properties in the same order.
    const pairs = properties.map((now, i) => ({ now, was: earlier.properties[i]! })).filter(({ now, was }) => !same(now.value, was.value))
    if (!pairs.length) continue
    const shown = pairs.filter(({ now }) => !now.hidden || pairs.length === 1)
    result.push({
      kind, id, name, storey,
      change: pairs.every(({ now }) => now.place) ? 'moved' : 'changed',
      fields: shown.map(({ now, was }) => ({
        label: now.label,
        before: was.text,
        after: now.text === was.text ? labels.rearranged(now.text) : now.text,
      })),
    })
  }
  for (const part of old.values()) {
    const { kind, id, name, storey } = part
    const fields = visible(part).map((p) => ({ label: p.label, before: p.text, after: null }))
    result.push({ kind, id, name, storey, change: 'removed', fields })
  }
  return result
}
