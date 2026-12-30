import { flights, openableWalls } from './house.ts'
import { along, bounds, distance, signedArea, type Vec2 } from './plane.ts'
import { hangs, lampSize } from './lamps.ts'
import { overhangs } from './roof.ts'
import type { House, Level, Stair, Wall } from './schema.ts'
import { exact, format, texts } from './texts.ts'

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

type Value = number | string | Vec2
interface Property {
  label: string
  value: Value
  text: string
  /** Says where the part is, not what it is like. */
  place: boolean
}

interface Part {
  kind: string
  /** Parts match by group and id; a window that becomes a door stays the same part. */
  group?: string
  id: string
  name: string | null
  storey: string | null
  properties: Property[]
  outline?: Vec2[]
  /** The two ends of a wall; its axis has no direction. */
  ends?: [Vec2, Vec2]
  /** Materials of a wall, left and right as seen from its first end. */
  sides?: (Named | undefined)[]
}

interface Named {
  id: string
  name: string
}

const point = ([x, y]: Vec2) => `(${exact(x)}; ${exact(y)})`

const metres = (label: string, value: number): Property => ({ label, value, text: `${exact(value)} m`, place: false })
/** The same turn may be written as -90 or 270. */
const degrees = (label: string, value: number): Property => ({ label, value: ((value % 360) + 360) % 360, text: `${exact(value)}°`, place: false })
const text = (label: string, value: string): Property => ({ label, value, text: value, place: false })
const count = (label: string, value: number): Property => ({ label, value, text: String(value), place: false })
const at = (label: string, value: Vec2): Property => ({ label, value, text: point(value), place: true })

/** Something the part refers to: compared by id, shown by name. */
const reference = (label: string, target: Named | undefined): Property => ({
  label, value: target?.id ?? '', text: target?.name ?? labels.none, place: false,
})

const samePoint = (a: Vec2, b: Vec2) => Math.abs(a[0] - b[0]) < EPS && Math.abs(a[1] - b[1]) < EPS

/** Same corners in the same order; first corner and direction do not matter. */
const sameOutline = (a: Vec2[], b: Vec2[]) =>
  a.length === b.length &&
  [b, b.toReversed()].some((other) => other.some((_, start) => a.every((p, i) => samePoint(p, other[(start + i) % other.length]!))))

function outlineProperties(outline: Vec2[]): Property[] {
  const box = bounds(outline)
  const area = Math.abs(signedArea(outline))
  const [width, depth] = [box.maxX - box.minX, box.maxY - box.minY]
  return [
    { label: labels.area, value: area, text: `${format(area)} m²`, place: false },
    { label: labels.size, value: [width, depth], text: `${exact(width)} × ${exact(depth)} m`, place: false },
    at(labels.corner, [box.minX, box.minY]),
  ]
}

function outlineFields(was: Vec2[], now: Vec2[]): { fields: Field[]; moved: boolean } {
  if (sameOutline(was, now)) return { fields: [], moved: true }
  const [before, after] = [outlineProperties(was), outlineProperties(now)]
  const fields = after.flatMap((p, i) => (p.text === before[i]!.text || same(p.value, before[i]!.value) ? [] : [{ label: p.label, before: before[i]!.text, after: p.text }]))
  const [from, to] = [bounds(was), bounds(now)]
  const shifted = was.map(([x, y]): Vec2 => [x + to.minX - from.minX, y + to.minY - from.minY])
  if (sameOutline(shifted, now)) return { fields: fields.filter((f) => f.label === labels.corner), moved: true }
  if (!fields.some((f) => f.label !== labels.corner)) {
    fields.push({ label: labels.shape, before: labels.corners(was.length), after: labels.rearranged(labels.corners(now.length)) })
  }
  return { fields, moved: false }
}

const endLabels = [labels.start, labels.end]
const endProperties = (ends: [Vec2, Vec2]) => ends.map((p, i) => at(endLabels[i]!, p))

/** Whether a wall is now drawn from its other end. */
const turnedRound = ([a, b]: [Vec2, Vec2], ends: [Vec2, Vec2]) => distance(a, ends[1]) + distance(b, ends[0]) < distance(a, ends[0]) + distance(b, ends[1])

function endFields([a, b]: [Vec2, Vec2], ends: [Vec2, Vec2]): Field[] {
  const now = turnedRound([a, b], ends) ? [ends[1], ends[0]] : ends
  return [a, b].flatMap((was, i) =>
    samePoint(was, now[i]!) ? [] : [{ label: endLabels[i]!, before: point(was), after: point(now[i]!) }],
  )
}

const sideProperty = (sides: Part['sides'] & {}): Property => ({
  label: labels.sides, value: sides.map((m) => m?.id ?? '').join(' / '), text: sides.map((m) => m?.name ?? labels.none).join(' / '), place: false,
})

function landingProperty({ podeste }: Stair): Property {
  const each = podeste.map(({ umriss, von, bis }) => {
    const box = bounds(umriss)
    return labels.landing(point([box.minX, box.minY]), point([box.maxX, box.maxY]), point(von), point(bis))
  })
  return { ...text(labels.landings, each.join('; ') || labels.none), place: true }
}

function parts(house: House): Part[] {
  const { lage, dach, aussen } = house
  const material = (id: string | undefined) => house.materialien.find((m) => m.id === id)
  const sides = (wall: Wall) => [wall.material_links ?? wall.material, wall.material_rechts ?? wall.material].map(material)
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
  type Add = (kind: string, id: string, name: string | null, properties: Property[], shape?: Pick<Part, 'outline' | 'ends' | 'sides'>) => void
  const inWalls = (level: Level, add: Add) => {
    for (const wall of level.waende) {
      add(labels.wall, wall.id, null, [
        metres(labels.length, distance(wall.von, wall.bis)),
        metres(labels.thickness, wall.staerke),
        text(labels.bearing, wall.tragend),
      ], { ends: [wall.von, wall.bis], sides: sides(wall) })
    }
    const walls = openableWalls(house, level)
    for (const o of level.oeffnungen) {
      const { wall, length } = walls.find((w) => w.wall.id === o.wand)!
      add(labels.openings[o.art], o.id, null, [
        text(labels.type, labels.openings[o.art]),
        metres(labels.width, o.breite),
        metres(labels.height, o.hoehe),
        metres(labels.sill, o.bruestung),
        count(labels.wings, o.fluegel),
        text(labels.railing, o.gelaender ? 'ja' : 'nein'),
        at(labels.middle, along(wall.von, wall.bis, (o.abstand + o.breite / 2) / length)),
      ])
    }
  }
  for (const storey of house.geschosse) {
    const add = (kind: string, id: string, name: string | null, properties: Property[], shape: Pick<Part, 'outline' | 'ends' | 'sides'> = {}) =>
      result.push({ kind, id, name, storey: storey.name, ...shape, group: kind in openings ? labels.opening : kind, properties: [{ label: labels.storey, value: storey.id, text: storey.name, place: true }, ...properties] })
    result.push({
      kind: labels.storey, id: storey.id, name: storey.name, storey: null,
      properties: [
        text(labels.name, storey.name),
        metres(labels.level, storey.hoehe_ok),
        metres(labels.slab, storey.deckenstaerke),
        text(labels.fullStorey, storey.vollgeschoss === undefined ? labels.unmarked : storey.vollgeschoss ? 'ja' : 'nein'),
        reference(labels.finish, material(storey.boden)),
      ],
      outline: storey.umriss,
    })
    inWalls(storey, add)
    for (const room of storey.raeume) {
      const floor = house.bodenaufbauten.find((b) => b.id === room.bodenaufbau)
      add(labels.room, room.id, room.name, [
        text(labels.name, room.name),
        reference(labels.floor, floor),
        text(labels.living, labels.shares[room.wohnflaeche]),
        reference(labels.finish, material(room.boden)),
      ], { outline: room.umriss })
    }
    for (const item of storey.moebel) {
      add(labels.furniture, item.id, item.name, [
        text(labels.type, labels.pieces[item.art]),
        metres(labels.width, item.breite),
        metres(labels.depth, item.tiefe),
        metres(labels.height, item.hoehe),
        metres(labels.underside, item.unterkante),
        at(labels.middle, item.ort),
        { ...degrees(labels.turn, item.drehung), place: true },
        reference(labels.material, material(item.material)),
      ])
    }
    for (const lamp of storey.lampen) {
      const { width, height } = lampSize(lamp)
      add(labels.lamp, lamp.id, lamp.name, [
        text(labels.type, labels.lamps[lamp.art]),
        { label: labels.brightness, value: lamp.lumen, text: `${lamp.lumen} lm`, place: false },
        { label: labels.lightColour, value: lamp.kelvin, text: `${lamp.kelvin} K`, place: false },
        metres(labels.width, width),
        metres(labels.height, height),
        lamp.unterkante === undefined ? text(labels.underside, hangs(lamp) ? labels.atCeiling : labels.usualHeight) : metres(labels.underside, lamp.unterkante),
        at(labels.middle, lamp.ort),
        { ...degrees(labels.turn, lamp.drehung), place: true },
      ])
    }
    for (const stair of storey.treppen) {
      const runs = flights(stair)
      add(labels.stair, stair.id, null, [
        metres(labels.width, stair.breite),
        metres(labels.length, runs.reduce((sum, f) => sum + distance(f.von, f.bis), 0)),
        text(labels.steps, runs.map((f) => f.steigungen).join(' + ')),
        reference(labels.leadsTo, house.geschosse.find((g) => g.id === stair.nach)),
        at(labels.foot, stair.von),
        at(labels.head, runs.at(-1)!.bis),
        landingProperty(stair),
      ])
    }
  }
  for (const m of house.materialien) {
    result.push({
      kind: labels.material, id: m.id, name: m.name, storey: null,
      properties: [
        text(labels.name, m.name),
        text(labels.colour, m.farbe.toLowerCase()),
        text(labels.pattern, [labels.patterns[m.muster], ...(m.masse ? [`${exact(m.masse[0])} × ${exact(m.masse[1])} m`] : [])].join(' ')),
        text(labels.texture, m.textur ?? labels.none),
      ],
    })
  }
  for (const floor of house.bodenaufbauten) {
    result.push({
      kind: labels.floor, id: floor.id, name: floor.name, storey: null,
      properties: [
        text(labels.name, floor.name),
        text(labels.layers, floor.schichten.map((s) => `${s.material} ${exact(s.dicke)} m${s.rohbau ? ` (${labels.shell})` : ''}`).join(', ')),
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
        text(labels.gableOverhang, overhangs(dach).gables.map((o) => `${exact(o)} m`).join(' / ')),
        metres(labels.thickness, dach.dicke),
        text(labels.covering, dach.deckung ?? labels.none),
        reference(labels.material, material(dach.material)),
      ],
    })
  }
  for (const dormer of dach?.gauben ?? []) {
    result.push({
      kind: labels.dormer, id: dormer.id, name: null, storey: null,
      properties: [
        metres(labels.width, dormer.breite),
        metres(labels.clear, dormer.hoehe),
        metres(labels.behind, dormer.zurueck),
        metres(labels.thickness, dormer.wandstaerke),
        text(labels.toFloor, dormer.bis_boden ? 'ja' : 'nein'),
        { ...text(labels.roofSide, labels.sidesOfRoof[dormer.seite]), place: true },
        { ...metres(labels.offset, dormer.abstand), place: true },
      ],
    })
  }
  for (const part of dach?.aufbauten ?? []) {
    result.push({
      kind: labels.rooftop, id: part.id, name: null, storey: null,
      properties: [
        text(labels.type, labels.rooftops[part.art]),
        metres(labels.width, part.breite),
        metres(labels.length, part.laenge),
        metres(labels.height, part.hoehe),
        { ...text(labels.roofSide, labels.sidesOfRoof[part.seite]), place: true },
        { ...metres(labels.offset, part.abstand), place: true },
        { ...metres(labels.behind, part.zurueck), place: true },
      ],
    })
  }
  for (const building of aussen.nebengebaeude) {
    result.push({
      kind: labels.outbuilding, id: building.id, name: building.name, storey: null,
      properties: [
        text(labels.name, building.name), metres(labels.level, building.hoehe_ok), metres(labels.clear, building.hoehe), metres(labels.roofThickness, building.dachstaerke),
      ],
      outline: building.umriss,
    })
    const add: Add = (kind, id, name, properties, shape = {}) =>
      result.push({ kind, id, name, storey: building.name, ...shape, group: kind in openings ? labels.opening : kind, properties: [{ label: labels.storey, value: building.id, text: building.name, place: true }, ...properties] })
    inWalls(building, add)
    for (const post of building.stuetzen) add(labels.post, post.id, null, [metres(labels.width, post.breite), at(labels.middle, post.ort)])
  }
  for (const terrace of aussen.terrassen) {
    result.push({
      kind: labels.terrace, id: terrace.id, name: terrace.name, storey: null,
      properties: [text(labels.name, terrace.name), metres(labels.level, terrace.hoehe_ok), text(labels.living, terrace.wohnflaeche ? 'ja' : 'nein')],
      outline: terrace.umriss,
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

const same = (a: Value, b: Value) =>
  typeof a === 'number' && typeof b === 'number' ? Math.abs(a - b) < EPS : Array.isArray(a) && Array.isArray(b) ? samePoint(a, b) : a === b

/** Everything about a part that exists on one side only. */
const describe = (part: Part) => [
  ...part.properties.filter((p) => p.label !== labels.storey),
  ...(part.sides ? [sideProperty(part.sides)] : []),
  ...(part.outline ? outlineProperties(part.outline) : []),
  ...(part.ends ? endProperties(part.ends) : []),
]

function difference(was: Part, now: Part): Difference | null {
  // The same group always has the same properties in the same order.
  const all = now.properties.map((p, i) => ({ p, q: was.properties[i]! }))
  if (was.sides && now.sides) {
    const sides = was.ends && now.ends && turnedRound(was.ends, now.ends) ? now.sides.toReversed() : now.sides
    all.push({ p: sideProperty(sides), q: sideProperty(was.sides) })
  }
  const pairs = all.filter(({ p, q }) => !same(p.value, q.value))
  const outline = was.outline && now.outline ? outlineFields(was.outline, now.outline) : { fields: [], moved: true }
  const ends = was.ends && now.ends ? endFields(was.ends, now.ends) : []
  const fields = [
    ...pairs.map(({ p, q }) => ({
      label: p.label,
      // Two targets of the same name are told apart by their id.
      before: p.text === q.text ? `${q.text} (${q.value})` : q.text,
      after: p.text === q.text ? `${p.text} (${p.value})` : p.text,
    })),
    ...outline.fields,
    ...ends,
  ]
  if (!fields.length) return null
  const moved = outline.moved && pairs.every(({ p }) => p.place)
  return { kind: now.kind, id: now.id, name: now.name, storey: now.storey, change: moved ? 'moved' : 'changed', fields }
}

/** What differs from one house to the other. Parts are matched by group and id. */
export function compareHouses(before: House, after: House): Difference[] {
  const key = (part: Part) => `${part.group ?? part.kind}\0${part.id}`
  const old = new Map(parts(before).map((part) => [key(part), part]))
  const result: Difference[] = []
  for (const part of parts(after)) {
    const { kind, id, name, storey } = part
    const earlier = old.get(key(part))
    old.delete(key(part))
    if (earlier) result.push(...[difference(earlier, part)].filter((d) => d !== null))
    else {
      const fields = describe(part).map((p) => ({ label: p.label, before: null, after: p.text }))
      result.push({ kind, id, name, storey, change: 'added', fields })
    }
  }
  for (const part of old.values()) {
    const { kind, id, name, storey } = part
    const fields = describe(part).map((p) => ({ label: p.label, before: p.text, after: null }))
    result.push({ kind, id, name, storey, change: 'removed', fields })
  }
  return result
}
