import { areaOutside, areaWithout } from './area.ts'
import { flights, houseToWorld, isPassage, openableWalls, stairAreas, stairRuns, stairwells, wallOutlines } from './house.ts'
import { livingAreas, type RoomArea } from './living.ts'
import { along, bounds, contains, corners, crossing, distance, distanceToSegment, edges, isRectangle, signedArea, strip, type Vec2 } from './plane.ts'
import { dormers, mainUnderside, roofParts, type RoofPart } from './roof.ts'
import type { House, Opening, Storey } from './schema.ts'
import { format, texts } from './texts.ts'
import type { World } from './walk.ts'

// What stands out in a design. Limits are rules of thumb (docs/bewerten-mit-claude.md), never building law.

const labels = texts.advice
const NARROW = 0.8
/** Comfortable length of a step: twice the riser plus the tread. */
const STEP = [0.59, 0.65] as const
const STEEP = 0.2
const WINDOW_SHARE = 1 / 8
/** How far daylight reaches into a room, in heights of the window's upper edge. */
const REACH = 2.5
const WIDE = 2.5
const LONGER = 0.15
const SLOPE = 1
/** Area and length up to which a difference counts as a slip of the drawing. */
const SLIP = 0.05
const BARE = 0.3
/** How far beside a wall the room or the outside is looked for. */
const BESIDE = 0.05
const EPSILON = 1e-6

export type Topic = keyof typeof labels.topics
export type Kind = keyof typeof labels.kinds

export interface Advice {
  topic: Topic
  /** hinweis: misses a rule of thumb; wert: a fact without judgement; fehlt: cannot be said. */
  kind: Kind
  /** Name of the part, and its id; null for the whole house. */
  place: string
  id: string | null
  text: string
}

/** How much of a→b lies inside the outline, in metres. */
function lengthInside(a: Vec2, b: Vec2, outline: Vec2[]): number {
  const cuts = edges(outline).flatMap(([c, d]) => crossing(a, b, c, d) ?? [])
  const stops = [0, ...cuts, 1].sort((x, y) => x - y)
  const share = stops.slice(1).reduce((sum, t, i) => sum + (contains(outline, along(a, b, (t + stops[i]!) / 2)) ? t - stops[i]! : 0), 0)
  return share * distance(a, b)
}

type Box = ReturnType<typeof bounds>
/** Whether the line can touch what lies in the box. */
const near = (line: Vec2[], box: Box) => {
  const l = bounds(line)
  return l.minX <= box.maxX && l.maxX >= box.minX && l.minY <= box.maxY && l.maxY >= box.minY
}

interface Side {
  /** The opening's line just beside the wall. */
  line: [Vec2, Vec2]
  /** The opening in the face of the wall. */
  face: [Vec2, Vec2]
  /** Null: no room there. */
  room: string | null
  outside: boolean
  /** How much of the opening leads out of the storey, in metres. */
  width: number
  /** Rooms the line may touch; comparing all of them takes too long in large houses. */
  near: Storey['raeume']
}

interface Place {
  opening: Opening
  sides: [Side, Side]
}

/** What lies on both sides of every opening. */
function openingsOf(house: House, storey: Storey): Place[] {
  const walls = openableWalls(house, storey).map((w) => w.wall)
  const boxes = storey.raeume.map((room) => ({ room, box: bounds(room.umriss) }))
  return storey.oeffnungen.map((opening) => {
    const { von, bis, staerke } = walls.find((w) => w.id === opening.wand)!
    // Before the front of a dormer lies the roof, although the storey and often the room reach on to the eaves.
    const dormer = dormers(house).find((d) => d.id === opening.wand)
    const length = distance(von, bis)
    const normal: Vec2 = [(von[1] - bis[1]) / length, (bis[0] - von[0]) / length]
    const [a, b] = [along(von, bis, opening.abstand / length), along(von, bis, (opening.abstand + opening.breite) / length)]
    const moved = (by: number): [Vec2, Vec2] => [[a[0] + normal[0] * by, a[1] + normal[1] * by], [b[0] + normal[0] * by, b[1] + normal[1] * by]]
    const side = (sign: 1 | -1): Side => {
      const line = moved(sign * (staerke / 2 + BESIDE))
      const middle = along(...line, 0.5)
      const face = moved((sign * staerke) / 2)
      if (dormer && !contains(dormer.outline, middle)) {
        return { line, face, room: null, outside: true, width: opening.breite, near: [] }
      }
      const close = boxes.filter(({ box }) => near(line, box)).map(({ room }) => room)
      return {
        line,
        face,
        room: close.find((r) => contains(r.umriss, middle))?.id ?? null,
        outside: !contains(storey.umriss, middle),
        width: opening.breite - lengthInside(...line, storey.umriss),
        near: close,
      }
    }
    return { opening, sides: [side(1), side(-1)] }
  })
}

const isOutward = ({ sides }: Place) => sides.some((s) => s.outside)
const percent = (share: number) => format(share * 100, 1)
const centimetres = (metres: number) => format(metres * 100, 1)
const partName = (o: Opening) => labels.part(texts.compare.openings[o.art], o.id)

function layout(house: House, storey: Storey, areas: RoomArea[], places: Place[]): Advice[] {
  const topic = 'aufteilung'
  const nameOf = (s: Side) => (s.outside ? labels.outdoors : (storey.raeume.find((r) => r.id === s.room)?.name ?? labels.noRoom))
  const ends = house.geschosse.flatMap((from) => from.treppen.flatMap((t) => [...(from === storey ? [t.von] : []), ...(t.nach === storey.id ? [flights(t).at(-1)!.bis] : [])]))
  const rooms = storey.raeume.flatMap((room, i): Advice[] => {
    const ways = places.filter((p) => isPassage(p.opening)).flatMap(({ sides: [a, b] }) => (a.room === room.id ? [nameOf(b)] : b.room === room.id ? [nameOf(a)] : []))
    const stairs = ends.filter((p) => contains(room.umriss, p)).length
    const box = bounds(room.umriss)
    const size = isRectangle(room.umriss) ? labels.size(format(box.maxX - box.minX), format(box.maxY - box.minY)) : null
    const at = { topic, place: room.name, id: room.id } as const
    return [
      { ...at, kind: 'wert', text: labels.room(format(areas[i]!.floor), size, ways.length, ways, stairs) },
      ...(ways.length || stairs ? [] : [{ ...at, kind: 'hinweis', text: labels.noWay } as const]),
    ]
  })
  const doors = storey.oeffnungen
    .filter((o) => isPassage(o) && o.breite < NARROW - EPSILON)
    .map((o): Advice => ({ topic, kind: 'hinweis', place: partName(o), id: o.id, text: labels.narrow(format(o.breite), format(NARROW)) }))
  return [...rooms, ...doors]
}

function stairs(house: House): Advice[] {
  const all = stairRuns(house).flatMap((s): Advice[] => {
    const [rise, run] = [Math.abs(s.top - s.bottom) / s.steps, distance(s.von, s.bis) / s.steps]
    const step = 2 * rise + run
    const at = { topic: 'aufteilung', place: labels.part(s.outside ? texts.compare.outsideStair : texts.compare.stair, s.id), id: s.id } as const
    const hint = (text: string): Advice => ({ ...at, kind: 'hinweis', text })
    return [
      { ...at, kind: 'wert', text: labels.stair(centimetres(rise), centimetres(run), format(s.width), centimetres(step)) },
      ...(step < STEP[0] - EPSILON || step > STEP[1] + EPSILON ? [hint(labels.step(centimetres(step), format(STEP[0] * 100, 0), format(STEP[1] * 100, 0)))] : []),
      ...(rise > STEEP + EPSILON ? [hint(labels.rise(centimetres(rise), format(STEEP * 100, 0)))] : []),
      ...(s.width < NARROW - EPSILON ? [hint(labels.stairWidth(format(s.width), format(NARROW)))] : []),
    ]
  })
  // Flights of the same kind say the same.
  return [...new Map(all.map((a) => [JSON.stringify([a.id, a.text]), a])).values()]
}

/** Roof windows over a storey. */
const roofWindows = (house: House, storey: Storey) => (storey.id === house.dach?.geschoss ? roofParts(house).filter((p) => p.kind === 'dachfenster') : [])

/** How much of a roof window lies over a room, from 0 to 1. */
function shareOver({ outline }: RoofPart, room: Vec2[]): number {
  if (!near(outline, bounds(room))) return 0
  const share = 1 - areaWithout([outline], [room]) / Math.abs(signedArea(outline))
  // Less is a slip of the drawing.
  return share > 0.01 ? share : 0
}

function daylight(house: House, storey: Storey, areas: RoomArea[], places: Place[]): Advice[] {
  const topic = 'tageslicht'
  /** Openings between this room and the outside, with the part of their area that belongs to it. */
  const lights = (room: Storey['raeume'][number], windows: boolean) =>
    places
      .filter((p) => (p.opening.art === 'fenster') === windows)
      .flatMap(({ opening, sides: [a, b] }) =>
        ([[a, b], [b, a]] as const).flatMap(([inner, outer]) => {
          if (!inner.near.includes(room)) return []
          const width = Math.min(lengthInside(...inner.line, room.umriss), outer.width)
          return width > EPSILON ? [{ face: inner.face, area: width * opening.hoehe, top: opening.bruestung + opening.hoehe }] : []
        }),
      )
  type Light = ReturnType<typeof lights>[number]
  const above = roofWindows(house, storey)
  const under = mainUnderside(house)
  /** Roof windows over this room; their light starts at the upper edge. */
  const fromAbove = (room: Storey['raeume'][number]): Light[] =>
    above.flatMap((part) => {
      const area = shareOver(part, room.umriss) * part.width * part.length
      const face: [Vec2, Vec2] = [part.outline[3], part.outline[2]]
      return area > 0 ? [{ face, area, top: under!(along(...face, 0.5)) - storey.hoehe_ok }] : []
    })
  const sum = (all: Light[]) => all.reduce((s, l) => s + l.area, 0)

  /** The corner worst lit: distance to its nearest opening, compared with how far that one reaches. */
  const farthest = (outline: Vec2[], all: Light[]) =>
    outline
      .map((p) => all.map(({ face, top }) => ({ far: distanceToSegment(...face, p), top })).reduce((best, l) => (l.far < best.far ? l : best)))
      .reduce((worst, l) => (l.far / l.top > worst.far / worst.top ? l : worst))

  const rooms = storey.raeume.flatMap((room, i): Advice[] => {
    if (room.wohnflaeche === 'keine') return []
    const { floor } = areas[i]!
    // Nothing of it is floor, for example a shaft filled by a stair.
    if (floor <= SLIP) return []
    const [windows, doors] = [[...lights(room, true), ...fromAbove(room)], lights(room, false)]
    const at = { topic, place: room.name, id: room.id } as const
    if (!windows.length) return [doors.length ? { ...at, kind: 'fehlt', text: labels.onlyDoors(format(sum(doors))) } : { ...at, kind: 'hinweis', text: labels.noWindow }]

    const enough = (area: number) => area >= floor * WINDOW_SHARE - EPSILON
    const [glass, withDoors] = [sum(windows), sum(windows) + sum(doors)]
    const fact = labels.windows(format(glass), percent(glass / floor), format(floor))
    const share: Advice = enough(glass)
      ? { ...at, kind: 'wert', text: fact }
      : enough(withDoors)
        ? { ...at, kind: 'fehlt', text: [fact, labels.withDoors(format(sum(doors)), percent(withDoors / floor)), labels.eighth].join(' ') }
        : { ...at, kind: 'hinweis', text: [fact, labels.eighth].join(' ') }

    const reached = ({ far, top }: { far: number; top: number }) => far <= REACH * top + EPSILON
    const worst = farthest(room.umriss, windows)
    const corner = labels.corner(format(worst.far), format(worst.top))
    const limit = labels.cornerLimit(format(REACH, 1), format(REACH * worst.top))
    const reach: Advice = reached(worst)
      ? { ...at, kind: 'wert', text: corner }
      : reached(farthest(room.umriss, [...windows, ...doors]))
        ? { ...at, kind: 'fehlt', text: [corner, limit, labels.doorCloser].join(' ') }
        : { ...at, kind: 'hinweis', text: [corner, limit].join(' ') }
    return [share, reach]
  })
  const lost = places
    .filter((p) => p.opening.art === 'fenster' && isOutward(p) && !p.sides.some((s) => s.near.some((r) => lengthInside(...s.line, r.umriss) > EPSILON)))
    .map(({ opening }): Advice => ({ topic, kind: 'fehlt', place: partName(opening), id: opening.id, text: labels.windowWithoutRoom }))
  const lostAbove = above
    .filter((w) => !storey.raeume.some((r) => shareOver(w, r.umriss) > 0))
    .map((w): Advice => ({ topic, kind: 'fehlt', place: labels.part(texts.compare.rooftops.dachfenster, w.id), id: w.id, text: labels.windowWithoutRoom }))
  return [...rooms, ...lost, ...lostAbove]
}

function storage(house: House, areas: RoomArea[][]): Advice[] {
  const topic = 'stauraum'
  const whole = { topic, kind: 'fehlt', place: labels.house, id: null } as const
  const perStorey = house.geschosse.flatMap((storey, i): Advice[] => {
    const at = { topic, place: storey.name, id: storey.id } as const
    const shelves = storey.moebel.filter((m) => m.art === 'regal')
    const total = (of: (m: (typeof shelves)[number]) => number) => format(shelves.reduce((s, m) => s + of(m), 0))
    const low = areas[i]!.reduce((s, r) => s + (r.low ?? 0), 0)
    const wells = stairwells(house, storey)
    return [
      ...(shelves.length ? [{ ...at, kind: 'wert', text: labels.shelves(shelves.length, total((m) => m.breite), total((m) => m.breite * m.tiefe)) } as const] : []),
      ...(low > SLIP ? [{ ...at, kind: 'wert', text: labels.low(format(low)) } as const] : []),
      ...areas[i]!.filter((r) => r.low === null).map((r) => ({ ...at, kind: 'fehlt', text: r.lowReason! }) as const),
      ...storey.treppen.flatMap((t): Advice[] => {
        const under = areaWithout(stairAreas(t), wells)
        return under > SLIP ? [{ topic, kind: 'wert', place: labels.part(texts.compare.stair, t.id), id: t.id, text: labels.underStair(format(under)) }] : []
      }),
    ]
  })
  const none = house.geschosse.every((g) => g.moebel.every((m) => m.art !== 'regal'))
  return [...perStorey, ...(none ? [{ ...whole, text: labels.noShelves }] : []), { ...whole, text: labels.useUnknown }]
}

/** Load-bearing walls that stand on nothing load-bearing. */
function bearing(house: House, storey: Storey, below: Storey): Advice[] {
  const topic = 'kosten'
  const outlines = wallOutlines(house, below)
  const [sure, possible] = [outlines.filter((w) => w.wall.tragend === 'ja'), outlines.filter((w) => w.wall.tragend !== 'nein')].map((all) => all.map((w) => w.outline)) as [Vec2[][], Vec2[][]]
  // Only the axis counts, so an upper wall may be thicker than the lower one.
  const THIN = 0.02
  const bare = (axis: Vec2[], cuts: Vec2[][]) => areaWithout([axis], cuts) / THIN
  const walls = storey.waende.filter((w) => w.tragend === 'ja').flatMap((w): Advice[] => {
    const axis = strip(w.von, w.bis, THIN)
    const at = { topic, place: labels.part(texts.compare.wall, w.id), id: w.id } as const
    const unsure = bare(axis, sure)
    if (unsure <= BARE) return []
    const none = bare(axis, possible)
    return [none > BARE ? { ...at, kind: 'hinweis', text: labels.unsupported(format(none)) } : { ...at, kind: 'fehlt', text: labels.supportUnknown(format(unsure)) }]
  })
  const unknown = storey.waende.filter((w) => w.tragend === 'unbekannt').length
  return [...walls, ...(unknown ? [{ topic, kind: 'fehlt', place: storey.name, id: storey.id, text: labels.bearingUnknown(unknown) } as const] : [])]
}

function ground(house: House, world: World | null): Pick<Advice, 'kind' | 'text'> {
  if (!world) return { kind: 'fehlt', text: labels.noPlot }
  const base = corners(house.geschosse[0]!.umriss).map((p) => houseToWorld(house.lage, p))
  if (!base.every((p) => world.measured(p))) return { kind: 'fehlt', text: labels.groundNotMeasured }
  const heights = base.map((p) => world.terrain(p))
  const difference = Math.max(...heights) - Math.min(...heights)
  const text = labels.ground(format(difference))
  return difference > SLOPE + EPSILON ? { kind: 'hinweis', text: `${text} ${labels.groundLimit(format(SLOPE, 0))}` } : { kind: 'wert', text }
}

function costs(house: House, places: Place[][], world: World | null): Advice[] {
  const topic = 'kosten'
  const outward = places.flat().filter(isOutward).map((p) => p.opening)
  const above = house.geschosse.flatMap((storey) => roofWindows(house, storey))
  const windows = [...outward.filter((o) => o.art === 'fenster').map((o) => [o.breite, o.hoehe] as const), ...above.map((w) => [w.width, w.length] as const)]
  const sizes = new Set(windows.map(([width, height]) => `${width.toFixed(3)}/${height.toFixed(3)}`)).size
  const area = outward.reduce((s, o) => s + o.breite * o.hoehe, 0) + above.reduce((s, w) => s + w.width * w.length, 0)
  const whole = { topic, place: labels.house, id: null } as const
  return [
    { ...whole, kind: 'wert', text: labels.openings(outward.length + above.length, format(area), sizes) },
    ...outward
      .filter((o) => o.breite > WIDE + EPSILON)
      .map((o): Advice => ({ topic, kind: 'hinweis', place: partName(o), id: o.id, text: labels.wide(format(o.breite), format(WIDE)) })),
    ...house.geschosse.flatMap((storey, i): Advice[] => {
      const at = { topic, place: storey.name, id: storey.id } as const
      const outline = corners(storey.umriss)
      const length = edges(outline).reduce((s, [a, b]) => s + distance(a, b), 0)
      const more = length / (4 * Math.sqrt(Math.abs(signedArea(outline)))) - 1
      const text = labels.outline(format(length), outline.length, percent(more))
      const below = house.geschosse[i - 1]
      const out = below ? areaOutside([storey.umriss], below.umriss) : 0
      return [
        more > LONGER + EPSILON ? { ...at, kind: 'hinweis', text: `${text} ${labels.outlineLimit(format(LONGER * 100, 0))}` } : { ...at, kind: 'wert', text },
        ...(out > SLIP ? [{ ...at, kind: 'hinweis', text: labels.reachesOut(format(out)) } as const] : []),
        ...(below ? bearing(house, storey, below) : []),
      ]
    }),
    { ...whole, ...ground(house, world) },
  ]
}

/** Everything worth knowing about a house. Without a world the ground is unknown. */
export function advise(house: House, world: World | null): Advice[] {
  // The share of terraces does not matter for rooms.
  const { storeys } = livingAreas(house, 0)
  const areas = storeys.map((s) => s.rooms)
  const places = house.geschosse.map((g) => openingsOf(house, g))
  // What concerns a single room is named under storage.
  const unclear = storeys.flatMap(({ id, name, rooms, reasons }) =>
    reasons.filter((reason) => !rooms.some((r) => r.reason === reason)).map((text): Advice => ({ topic: 'aufteilung', kind: 'fehlt', place: name, id, text })),
  )
  return [
    ...unclear,
    ...house.geschosse.flatMap((storey, i) => layout(house, storey, areas[i]!, places[i]!)),
    ...stairs(house),
    ...house.geschosse.flatMap((storey, i) => daylight(house, storey, areas[i]!, places[i]!)),
    ...storage(house, areas),
    ...costs(house, places, world),
  ]
}
