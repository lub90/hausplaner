import { z } from 'zod'
import { wallHeight } from './house.ts'
import { along, bounds, crossesItself, distance, isRectangle, signedArea, type Vec2 } from './plane.ts'
import {
  houseSchema,
  plotSchema,
  projectSchema,
  surroundingsSchema,
  type House,
  type Plot,
  type Project,
  type Surroundings,
} from './schema.ts'
import { createTerrain } from './terrain.ts'
import { texts } from './texts.ts'

export type Result<T> = { ok: true; value: T } | { ok: false; errors: string[] }

z.config(z.locales.de())

const EPS = 0.001
/** Metres of fence the view can draw without a noticeable wait. */
const MAX_FENCES = 5000

export const duplicates = (ids: string[]) => [...new Set(ids.filter((id, i) => ids.indexOf(id) !== i))]

/** Only the place of the mistake: the engine's own message quotes the file's content. */
function jsonPlace({ message }: Error): string {
  const place = /line (\d+) column (\d+)/.exec(message)
  return place ? texts.jsonAt(place[1]!, place[2]!) : texts.jsonIncomplete
}

export function parse<T>(schema: z.ZodType<T>, text: string, check: (value: T) => string[]): Result<T> {
  if (text.trim() === '') return { ok: false, errors: [texts.emptyFile] }
  let raw: unknown
  try {
    raw = JSON.parse(text.replace(/^\uFEFF/, ''))
  } catch (error) {
    return { ok: false, errors: [texts.invalidJson(jsonPlace(error as Error))] }
  }
  const parsed = schema.safeParse(raw)
  if (!parsed.success) {
    return { ok: false, errors: parsed.error.issues.map((i) => `${i.path.join('.') || '(Datei)'}: ${i.message}`) }
  }
  const errors = check(parsed.data)
  return errors.length ? { ok: false, errors } : { ok: true, value: parsed.data }
}

export const parseProject = (text: string): Result<Project> => parse(projectSchema, text, () => [])
export const parsePlot = (text: string): Result<Plot> => parse(plotSchema, text, checkPlot)
export const parseSurroundings = (text: string): Result<Surroundings> => parse(surroundingsSchema, text, checkSurroundings)
export const parseHouse = (text: string): Result<House> => parse(houseSchema, text, checkHouse)

/** What is wrong with an outline. Crossing sides would make areas come out too small. */
function outlineErrors(name: string, outline: Vec2[]): string[] {
  if (Math.abs(signedArea(outline)) <= EPS) return [texts.noArea(name)]
  return crossesItself(outline) ? [texts.crossingSides(name)] : []
}

function checkPlot(plot: Plot): string[] {
  const errors = plot.nachbargebaeude.flatMap((b) => outlineErrors(b.name, b.grundriss))
  errors.push(...outlineErrors('grenze', plot.grundstueck.grenze))
  if (!createTerrain(plot.gelaende_hoehenpunkte)) errors.push(texts.terrainInLine)
  return errors
}

function checkSurroundings(s: Surroundings): string[] {
  const ids = [...s.texturen, ...s.flaechen, ...s.zaeune, ...s.baeume, ...(s.himmel?.bilder ?? [])].map((part) => part.id)
  const errors = [...new Set(ids.filter((id, i) => ids.indexOf(id) !== i))].map(texts.duplicateId)
  const looks = [s.boden, ...s.flaechen, ...s.zaeune, ...s.gebaeude.flatMap((b) => [b, ...b.seiten, ...(b.dach ? [b.dach] : [])])]
  const known = new Set(s.texturen.map((t) => t.id))
  for (const name of new Set(looks.map((l) => l.textur))) {
    if (name !== undefined && !known.has(name)) errors.push(texts.unknownTexture(name))
  }
  const fences = s.zaeune.flatMap((f) => f.verlauf.slice(1).map((p, i) => distance(p, f.verlauf[i]!)))
  if (fences.reduce((sum, length) => sum + length, 0) > MAX_FENCES) errors.push(texts.fencesTooLong(MAX_FENCES))
  for (const area of s.flaechen) if (Math.abs(signedArea(area.umriss)) <= EPS) errors.push(texts.noArea(area.id))
  for (const fence of s.zaeune) {
    if (fence.verlauf.every((p) => distance(p, fence.verlauf[0]!) < EPS)) errors.push(texts.fenceWithoutLength(fence.id))
  }
  return errors
}

function checkHouse(house: House): string[] {
  const errors: string[] = []
  const storeys = house.geschosse
  const ids = [
    ...storeys.flatMap((g) => [g, ...g.waende, ...g.oeffnungen, ...g.raeume, ...g.treppen, ...g.moebel]),
    ...house.bodenaufbauten,
    ...house.materialien,
    ...house.aussen.terrassen,
    ...house.aussen.treppen,
    ...(house.dach ? [house.dach] : []),
  ].map((part) => part.id)
  for (const id of duplicates(ids)) errors.push(texts.duplicateId(id))

  storeys.forEach((storey, i) => {
    const below = storeys[i - 1]
    if (below && storey.hoehe_ok - storey.deckenstaerke <= below.hoehe_ok) errors.push(texts.storeysNotAscending(storey.id))
    errors.push(...outlineErrors(storey.id, storey.umriss))
    for (const wall of storey.waende) {
      if (distance(wall.von, wall.bis) < EPS) errors.push(texts.wallWithoutLength(wall.id))
    }
    for (const room of storey.raeume) {
      errors.push(...outlineErrors(room.id, room.umriss))
      if (room.bodenaufbau && !house.bodenaufbauten.some((b) => b.id === room.bodenaufbau)) {
        errors.push(texts.unknownFloor(room.id, room.bodenaufbau))
      }
    }
    for (const stair of storey.treppen) {
      if (distance(stair.von, stair.bis) < EPS) errors.push(texts.stairWithoutLength(stair.id))
      const target = storeys.find((g) => g.id === stair.nach)
      if (!target) errors.push(texts.unknownStorey(stair.id, stair.nach))
      else if (target.hoehe_ok <= storey.hoehe_ok) errors.push(texts.stairNotUp(stair.id))
    }
  })
  for (const terrace of house.aussen.terrassen) errors.push(...outlineErrors(terrace.id, terrace.umriss))
  for (const stair of house.aussen.treppen) {
    if (distance(stair.von, stair.bis) < EPS) errors.push(texts.stairWithoutLength(stair.id))
  }

  for (const [part, material] of usedMaterials(house)) {
    if (!house.materialien.some((m) => m.id === material)) errors.push(texts.unknownMaterial(part, material))
  }

  errors.push(...checkRoof(house))
  // Opening heights depend on sound storeys and roof.
  if (errors.length === 0) for (const storey of storeys) errors.push(...checkOpenings(house, storey))
  return errors
}

/** Every use of a material, as id of the part and id of the material. */
function usedMaterials(house: House): [string, string][] {
  const uses = house.geschosse.flatMap((g) => [
    [g.id, g.boden],
    ...g.raeume.map((r) => [r.id, r.boden]),
    ...g.waende.flatMap((w) => [w.material, w.material_links, w.material_rechts].map((m) => [w.id, m])),
    ...g.moebel.map((f) => [f.id, f.material]),
  ])
  return [...uses, [house.dach?.id, house.dach?.material]].filter((use): use is [string, string] => use[1] !== undefined)
}

function checkRoof(house: House): string[] {
  const roof = house.dach
  if (!roof) return []
  const storey = house.geschosse.find((g) => g.id === roof.geschoss)
  if (!storey) return [texts.unknownStorey(roof.id, roof.geschoss)]
  if (storey !== house.geschosse.at(-1)) return [texts.roofNotOnTop]
  if (!isRectangle(storey.umriss)) return [texts.roofOutline]
  if (roof.form !== 'flachdach' && roof.neigung <= 0) return [texts.roofSlope]
  const box = bounds(storey.umriss)
  const [x, y] = [box.maxX - box.minX, box.maxY - box.minY]
  if (roof.form === 'walmdach' && (roof.firstrichtung === 'x' ? x < y - EPS : y < x - EPS)) return [texts.hipRidge]
  return []
}

function checkOpenings(house: House, storey: House['geschosse'][number]): string[] {
  const errors: string[] = []
  storey.oeffnungen.forEach((o, i) => {
    const wall = storey.waende.find((w) => w.id === o.wand)
    if (!wall) return errors.push(texts.unknownWall(o.id, o.wand))
    const length = distance(wall.von, wall.bis)
    if (o.abstand + o.breite > length + EPS) return errors.push(texts.openingTooLong(o.id, wall.id, length))
    // The upper edge of a wall is concave, so its lowest place over an opening is at one of its sides.
    const height = Math.min(
      ...[o.abstand, o.abstand + o.breite].map((s) => wallHeight(house, storey, along(wall.von, wall.bis, s / length))),
    )
    if (o.bruestung + o.hoehe > height + EPS) errors.push(texts.openingTooHigh(o.id, height))
    for (const other of storey.oeffnungen.slice(i + 1)) {
      if (
        other.wand === o.wand &&
        o.abstand < other.abstand + other.breite - EPS &&
        other.abstand < o.abstand + o.breite - EPS &&
        o.bruestung < other.bruestung + other.hoehe - EPS &&
        other.bruestung < o.bruestung + o.hoehe - EPS
      ) {
        errors.push(texts.openingsOverlap(o.id, other.id))
      }
    }
  })
  return errors
}
