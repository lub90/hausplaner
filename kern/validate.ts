import { z } from 'zod'
import { flights, levels, openableWalls, wallProfile } from './house.ts'
import { along, bounds, crossesItself, distance, isRectangle, signedArea, type Vec2 } from './plane.ts'
import {
  houseSchema,
  plotSchema,
  projectSchema,
  surroundingsSchema,
  type House,
  type Level,
  type Plot,
  type Project,
  type Surroundings,
} from './schema.ts'
import { dormers, mainUnderside, ridgeHeight, roofParts } from './roof.ts'
import { createTerrain } from './terrain.ts'
import { texts } from './texts.ts'

export type Result<T> = { ok: true; value: T } | { ok: false; errors: string[] }

z.config(z.locales.de())

const EPS = 0.001
/** Metres of fence the view can draw without a noticeable wait. */
const MAX_FENCES = 5000
const MAX_MODELS = 20
/** Everything of one neighbour that is drawn for itself. */
const MAX_PARTS = 1000
/** Every corner is tested for every point of the ground on the screen. */
const MAX_CORNERS = 200
/** Metres of vertical edges in the ground. */
const MAX_EDGES = 2000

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

/** A neighbour, seen from outside only: without what tells about its inside. Its look comes from the surroundings. */
export function parseModel(text: string): Result<House> {
  const result = parseHouse(text)
  if (!result.ok) return result
  const house = result.value
  const { terrassen, treppen, nebengebaeude } = house.aussen
  const flightsInside = house.geschosse.flatMap((g) => g.treppen.flatMap(flights))
  const parts =
    levels(house).reduce((sum, level) => sum + 1 + level.waende.length + level.oeffnungen.length, 0) +
    nebengebaeude.reduce((sum, b) => sum + b.stuetzen.length, 0) +
    terrassen.length +
    [...flightsInside, ...treppen].reduce((sum, flight) => sum + flight.steigungen, 0)
  if (parts > MAX_PARTS) return { ok: false, errors: [texts.modelTooDetailed(MAX_PARTS)] }
  return { ok: true, value: { ...house, bodenaufbauten: [], materialien: [], geschosse: house.geschosse.map((g) => ({ ...g, raeume: [], moebel: [], lampen: [] })) } }
}

/** What is wrong with an outline. Crossing sides would make areas come out too small. */
function outlineErrors(name: string, outline: Vec2[]): string[] {
  if (Math.abs(signedArea(outline)) <= EPS) return [texts.noArea(name)]
  return crossesItself(outline) ? [texts.crossingSides(name)] : []
}

function checkPlot(plot: Plot): string[] {
  const errors = plot.nachbargebaeude.flatMap((b) => outlineErrors(b.name, b.grundriss))
  errors.push(...outlineErrors('grenze', plot.grundstueck.grenze))
  if (!createTerrain(plot.gelaende_hoehenpunkte)) errors.push(texts.terrainInLine)
  const steps = plot.gelaende_stufen
  errors.push(...duplicates(steps.map((s) => s.id)).map(texts.duplicateId))
  if (steps.reduce((sum, s) => sum + s.umriss.length, 0) > MAX_CORNERS) errors.push(texts.tooManyCorners(MAX_CORNERS))
  const edges = steps.filter((s) => s.boeschung === 0).flatMap(({ umriss }) =>
    umriss.map(([x, y], i) => distance([x, y], [umriss.at(i - 1)![0], umriss.at(i - 1)![1]])))
  if (edges.reduce((sum, length) => sum + length, 0) > MAX_EDGES) errors.push(texts.edgesTooLong(MAX_EDGES))
  // Its height comes from triangles between the corners.
  for (const s of steps) {
    const wrong = outlineErrors(s.id, s.umriss.map(([x, y]) => [x, y]))
    errors.push(...(wrong.length || createTerrain(s.umriss) ? wrong : [texts.noArea(s.id)]))
  }
  return errors
}

function checkSurroundings(s: Surroundings): string[] {
  const ids = [...s.texturen, ...s.flaechen, ...s.zaeune, ...s.baeume, ...(s.himmel?.bilder ?? [])].map((part) => part.id)
  const names = s.gebaeude.map((b) => b.name)
  const errors = [
    ...duplicates(ids).map(texts.duplicateId),
    ...duplicates(s.stufen.map((step) => step.id)).map(texts.duplicateId),
    ...duplicates(names).map(texts.duplicateBuilding),
  ]
  const parts = s.gebaeude.flatMap((b) => [b, ...b.seiten, b.dach, b.sockel, b.gauben]).filter((part) => part !== undefined)
  const looks = [s.boden, ...s.flaechen, ...s.zaeune, ...s.stufen, ...parts]
  if (s.gebaeude.filter((b) => b.modell !== undefined).length > MAX_MODELS) errors.push(texts.tooManyModels(MAX_MODELS))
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
    ...storeys.flatMap((g) => [g, ...g.waende, ...g.oeffnungen, ...g.raeume, ...g.treppen, ...g.moebel, ...g.lampen]),
    ...house.bodenaufbauten,
    ...house.materialien,
    ...house.aussen.terrassen,
    ...house.aussen.nebengebaeude.flatMap((b) => [b, ...b.waende, ...b.oeffnungen, ...b.stuetzen]),
    ...house.aussen.treppen,
    ...(house.dach ? [house.dach, ...house.dach.gauben, ...house.dach.aufbauten] : []),
  ].map((part) => part.id)
  for (const id of duplicates(ids)) errors.push(texts.duplicateId(id))

  storeys.forEach((storey, i) => {
    const below = storeys[i - 1]
    if (below && storey.hoehe_ok - storey.deckenstaerke <= below.hoehe_ok) errors.push(texts.storeysNotAscending(storey.id))
    for (const room of storey.raeume) {
      errors.push(...outlineErrors(room.id, room.umriss))
      if (room.bodenaufbau && !house.bodenaufbauten.some((b) => b.id === room.bodenaufbau)) {
        errors.push(texts.unknownFloor(room.id, room.bodenaufbau))
      }
    }
    for (const stair of storey.treppen) {
      if (flights(stair).some((f) => distance(f.von, f.bis) < EPS)) errors.push(texts.stairWithoutLength(stair.id))
      errors.push(...stair.podeste.flatMap((p) => outlineErrors(stair.id, p.umriss)))
      const target = storeys.find((g) => g.id === stair.nach)
      if (!target) errors.push(texts.unknownStorey(stair.id, stair.nach))
      else if (target.hoehe_ok <= storey.hoehe_ok) errors.push(texts.stairNotUp(stair.id))
    }
  })
  for (const level of levels(house)) {
    errors.push(...outlineErrors(level.id, level.umriss))
    for (const wall of level.waende) {
      if (distance(wall.von, wall.bis) < EPS) errors.push(texts.wallWithoutLength(wall.id))
    }
  }
  for (const terrace of house.aussen.terrassen) errors.push(...outlineErrors(terrace.id, terrace.umriss))
  for (const stair of house.aussen.treppen) {
    if (distance(stair.von, stair.bis) < EPS) errors.push(texts.stairWithoutLength(stair.id))
  }

  for (const [part, material] of usedMaterials(house)) {
    if (!house.materialien.some((m) => m.id === material)) errors.push(texts.unknownMaterial(part, material))
  }

  errors.push(...checkRoof(house))
  // Opening heights depend on sound storeys and roof.
  if (errors.length === 0) for (const level of levels(house)) for (const error of checkOpenings(house, level)) errors.push(error)
  return errors
}

/** Every use of a material, as id of the part and id of the material. */
function usedMaterials(house: House): [string, string][] {
  const uses = house.geschosse.flatMap((g) => [
    [g.id, g.boden],
    ...g.raeume.map((r) => [r.id, r.boden]),
    ...g.moebel.map((f) => [f.id, f.material]),
  ])
  const walls = levels(house).flatMap((l) => l.waende.flatMap((w) => [w.material, w.material_links, w.material_rechts].map((m) => [w.id, m])))
  return [...uses, ...walls, [house.dach?.id, house.dach?.material]].filter((use): use is [string, string] => use[1] !== undefined)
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
  if (roof.form !== 'satteldach' && roof.ueberstand_giebel !== undefined) return [texts.gableOverhang]
  return [...checkDormers(house, storey.hoehe_ok), ...checkRoofParts(house)]
}

function checkDormers(house: House, floor: number): string[] {
  const { form, gauben, firstrichtung } = house.dach!
  if (!gauben.length) return []
  if (form !== 'satteldach') return [texts.dormerRoof]
  const errors: string[] = []
  const box = bounds(house.geschosse.at(-1)!.umriss)
  const end = firstrichtung === 'x' ? box.maxX : box.maxY
  const ridge = ridgeHeight(house)!
  const all = dormers(house)
  all.forEach((d, i) => {
    if (d.to > end + EPS) errors.push(texts.dormerTooWide(d.id))
    if (d.to - d.from < 2 * d.wall + 0.1) errors.push(texts.dormerTooNarrow(d.id))
    const atFront = mainUnderside(house)!(d.at(d.from, d.front))
    if (d.ceiling > ridge - 0.01) errors.push(texts.dormerTooHigh(d.id, ridge - floor))
    else if (d.back <= d.front + EPS) errors.push(texts.dormerTooLow(d.id, atFront - floor))
    else if (d.back < d.front + d.wall + 0.01) errors.push(texts.dormerTooFlat(d.id))
    for (const other of all.slice(i + 1)) {
      const sameSide = gauben.find((g) => g.id === d.id)!.seite === gauben.find((g) => g.id === other.id)!.seite
      if (sameSide && d.from < other.to - EPS && other.from < d.to - EPS) errors.push(texts.dormersOverlap(d.id, other.id))
    }
  })
  return errors
}

function checkRoofParts(house: House): string[] {
  const { form, aufbauten, firstrichtung, ueberstand, gauben } = house.dach!
  if (!aufbauten.length) return []
  if (form !== 'satteldach') return [texts.rooftopRoof]
  // Windows are holes in the roof and need a little of it all around.
  const RIM = 0.005
  const errors: string[] = []
  const box = bounds(house.geschosse.at(-1)!.umriss)
  const [end, depth] = firstrichtung === 'x' ? [box.maxX, box.maxY - box.minY] : [box.maxY, box.maxX - box.minX]
  const parts = roofParts(house)
  const raised = dormers(house).map((d, i) => ({ id: d.id, side: gauben[i]!.seite, from: d.from, to: d.to, low: d.front, high: d.back }))
  parts.forEach((p, i) => {
    if (p.to > end + EPS) errors.push(texts.rooftopAside(p.id))
    if (p.low < RIM - ueberstand) errors.push(texts.rooftopEaves(p.id))
    if (p.high > depth / 2 - RIM) errors.push(texts.rooftopRidge(p.id))
    for (const other of [...parts.slice(i + 1), ...raised]) {
      const apart = p.from >= other.to - EPS || other.from >= p.to - EPS || p.low >= other.high - EPS || other.low >= p.high - EPS
      if (p.side === other.side && !apart) errors.push(texts.rooftopsOverlap(p.id, other.id))
    }
  })
  return errors
}

function checkOpenings(house: House, storey: Level): string[] {
  if (!storey.oeffnungen.length) return []
  const errors: string[] = []
  const walls = openableWalls(house, storey)
  storey.oeffnungen.forEach((o, i) => {
    const shape = walls.find((w) => w.wall.id === o.wand)
    if (!shape) return errors.push(texts.unknownWall(o.id, o.wand))
    const { wall, length, bottom } = shape
    if (o.abstand + o.breite > length + EPS) return errors.push(texts.openingTooLong(o.id, wall.id, length))
    // A little inside, so that a jump exactly at the side does not count.
    const [left, right] = [o.abstand + EPS, o.abstand + o.breite - EPS].map((s) => along(wall.von, wall.bis, s / length)) as [Vec2, Vec2]
    const height = Math.min(...wallProfile(house, storey, left, right).map((p) => p[1]))
    if (o.bruestung + o.hoehe > height + 2 * EPS) errors.push(texts.openingTooHigh(o.id, height))
    if (bottom && o.bruestung < bottom[0]![1] - EPS) errors.push(texts.openingBelowWall(o.id, bottom[0]![1]))
    for (const other of storey.oeffnungen.slice(i + 1)) {
      if (
        other.wand === o.wand &&
        o.abstand < other.abstand + other.breite - EPS &&
        other.abstand < o.abstand + o.breite - EPS &&
        o.bruestung < other.bruestung + other.hoehe - EPS &&
        other.bruestung < o.bruestung + o.hoehe - EPS
      ) {
        errors.push(texts.openingsOverlap(o.id, other.id))
        break
      }
    }
  })
  return errors
}
