import { unionArea } from './area.ts'
import { houseToWorld, storeyAbove } from './house.ts'
import { bounds, contains, corners, crossing, distance, distanceToOutline, distanceToSegment, edges, middlesBetween, signedArea, strip, type Vec2 } from './plane.ts'
import { dormers, overhangs, roofSkin, type RoofSkin } from './roof.ts'
import type { House, Storey } from './schema.ts'
import { format, texts } from './texts.ts'
import type { World } from './walk.ts'

// The values rules can refer to. Each has one fixed formula, described in docs/projektformat.md.

type Unit = 'm' | 'm²' | '°' | ''
interface Measure {
  label: string
  unit: Unit
  /** Text values are compared with a list only. */
  text?: true
}

const labels = texts.measures
const measures = {
  grundflaeche_haus: { label: labels.grundflaeche_haus, unit: 'm²' },
  grundflaeche_mit_terrassen: { label: labels.grundflaeche_mit_terrassen, unit: 'm²' },
  grz_haus: { label: labels.grz_haus, unit: '' },
  grz_mit_terrassen: { label: labels.grz_mit_terrassen, unit: '' },
  erdgeschoss_nn: { label: labels.erdgeschoss_nn, unit: 'm' },
  traufhoehe_nn: { label: labels.traufhoehe_nn, unit: 'm' },
  traufhoehe_ueber_eg: { label: labels.traufhoehe_ueber_eg, unit: 'm' },
  traufhoehe_ueber_gelaende_tief: { label: labels.traufhoehe_ueber_gelaende_tief, unit: 'm' },
  traufhoehe_ueber_gelaende_mittel: { label: labels.traufhoehe_ueber_gelaende_mittel, unit: 'm' },
  traufhoehe_ueber_gelaende_hoch: { label: labels.traufhoehe_ueber_gelaende_hoch, unit: 'm' },
  firsthoehe_nn: { label: labels.firsthoehe_nn, unit: 'm' },
  firsthoehe_ueber_eg: { label: labels.firsthoehe_ueber_eg, unit: 'm' },
  firsthoehe_ueber_gelaende_tief: { label: labels.firsthoehe_ueber_gelaende_tief, unit: 'm' },
  firsthoehe_ueber_gelaende_mittel: { label: labels.firsthoehe_ueber_gelaende_mittel, unit: 'm' },
  firsthoehe_ueber_gelaende_hoch: { label: labels.firsthoehe_ueber_gelaende_hoch, unit: 'm' },
  dachneigung: { label: labels.dachneigung, unit: '°' },
  kniestock: { label: labels.kniestock, unit: 'm' },
  dachueberstand: { label: labels.dachueberstand, unit: 'm' },
  dachform: { label: labels.dachform, unit: '', text: true },
  dachdeckung: { label: labels.dachdeckung, unit: '', text: true },
  geschosse: { label: labels.geschosse, unit: '' },
  vollgeschosse: { label: labels.vollgeschosse, unit: '' },
  hauslaenge: { label: labels.hauslaenge, unit: 'm' },
  hausbreite: { label: labels.hausbreite, unit: 'm' },
  grenzabstand: { label: labels.grenzabstand, unit: 'm' },
  abstandsflaeche_reserve: { label: labels.abstandsflaeche_reserve, unit: 'm' },
} satisfies Record<string, Measure>

export type MeasureName = keyof typeof measures
export const MEASURES: Record<MeasureName, Measure> = measures

export interface Measured {
  value: number | string | null
  /** Why there is no value. */
  reason: string | null
  /** The setback's reserve at the closest of the parts that may need one of their own: dormers, outbuildings, high terraces and outside stairs. */
  outside?: { name: string; value: number }
}

const known = (value: number | string): Measured => ({ value, reason: null })
const unknown = (reason: string): Measured => ({ value: null, reason })

/** How deep the free area in front of a wall must be. All numbers are part of the rule. */
export interface Setback {
  /** Share of the wall height. */
  faktor: number
  mindestens: number
  schmale_wand?: { bis: number; mindestens: number } | undefined
  /** Roofs steeper than `ueber` add this share of their height; the steepest limit passed counts. */
  dach: { ueber: number; anteil: number }[]
  /** Share of the gable's height. */
  giebel_anteil: number
  /** Up to here an overhang does not count. */
  ueberstand_bis: number
  /** Terraces and outside stairs up to this height over the ground need no free area. */
  aussen_bis: number
}

/** Outlines in world coordinates. */
export const PARTS = ['haus', 'dach', 'terrassen', 'aussentreppen', 'nebengebaeude'] as const
export type Part = (typeof PARTS)[number]
export function outlines(house: House, part: Part): Vec2[][] | null {
  const world = (outline: Vec2[]) => outline.map((p) => houseToWorld(house.lage, p))
  switch (part) {
    case 'haus':
      return house.geschosse.map((g) => world(g.umriss))
    case 'terrassen':
      return house.aussen.terrassen.map((t) => world(t.umriss))
    case 'aussentreppen':
      return house.aussen.treppen.map((t) => world(strip(t.von, t.bis, t.breite)))
    case 'nebengebaeude':
      return house.aussen.nebengebaeude.map((b) => world(b.umriss))
    case 'dach': {
      const storey = house.geschosse.find((g) => g.id === house.dach?.geschoss)
      if (!storey) return null
      const box = bounds(storey.umriss)
      const { eaves, gables } = overhangs(house.dach!)
      const [x, y] = house.dach!.firstrichtung === 'x' ? [gables, [eaves, eaves] as const] : [[eaves, eaves] as const, gables]
      return [world([[box.minX - x[0], box.minY - y[0]], [box.maxX + x[1], box.minY - y[0]], [box.maxX + x[1], box.maxY + y[1]], [box.minX - x[0], box.maxY + y[1]]])]
    }
  }
}

const ALL_SEALED: Part[] = ['haus', 'terrassen', 'aussentreppen', 'nebengebaeude']

/** Shortest distance between two outlines' lines; 0 when they cross. */
function gap(a: Vec2[], b: Vec2[]): number {
  let best = Infinity
  for (const [p, q] of edges(a)) {
    for (const [r, s] of edges(b)) {
      if (crossing(p, q, r, s) !== null) return 0
      best = Math.min(best, distanceToSegment(p, q, r), distanceToSegment(p, q, s), distanceToSegment(r, s, p), distanceToSegment(r, s, q))
    }
  }
  return best
}

/** How far the sides of `line` reach into the outline: the deepest corner, or the middle of a part between two crossings. */
function reach(line: Vec2[], outline: Vec2[]): number {
  let deepest = 0
  for (const [a, b] of edges(line)) {
    for (const p of [a, ...middlesBetween(a, b, outline)]) if (contains(outline, p)) deepest = Math.max(deepest, distanceToOutline(outline, p))
  }
  return deepest
}

function boundaryDistance(house: House, boundary: Vec2[]): number {
  const storeys = outlines(house, 'haus')!
  const outside = storeys.flat().filter((p) => !contains(boundary, p)).map((p) => distanceToOutline(boundary, p))
  const inner = storeys.map((outline) => reach(boundary, outline)).filter((depth) => depth > 1e-6)
  const farthest = Math.max(0, ...outside, ...inner)
  return farthest > 0 ? -farthest : Math.min(...storeys.map((outline) => gap(outline, boundary)))
}

/** Free depth straight in front of the whole side a→b; `out` points away from the house. */
function freeDepth([a, b]: [Vec2, Vec2], out: Vec2, boundary: Vec2[]): number {
  if (middlesBetween(a, b, boundary).some((p) => !contains(boundary, p))) return 0
  const length = distance(a, b)
  const [ux, uy] = [(b[0] - a[0]) / length, (b[1] - a[1]) / length]
  const local = (p: Vec2): Vec2 => [(p[0] - a[0]) * ux + (p[1] - a[1]) * uy, (p[0] - a[0]) * out[0] + (p[1] - a[1]) * out[1]]
  let depth = Infinity
  for (const [from, to] of edges(boundary)) {
    const [p, q] = [local(from), local(to)]
    // The part of this line in front of the side.
    const [low, high] = [Math.max(0, Math.min(p[0], q[0])), Math.min(length, Math.max(p[0], q[0]))]
    if (low >= high) continue
    const at = (s: number) => p[1] + ((q[1] - p[1]) * (s - p[0])) / (q[0] - p[0])
    const [first, last] = [at(low), at(high)]
    if (Math.max(first, last) < 0) continue
    depth = Math.min(depth, Math.max(0, Math.min(first, last)))
  }
  return depth
}

/** What the roof adds to the height of one side of the top storey. */
function roofShare(skin: RoofSkin, side: [Vec2, Vec2], house: House, rule: Setback): number {
  const roof = house.dach!
  const alongX = Math.abs(side[1][0] - side[0][0]) > Math.abs(side[1][1] - side[0][1])
  const rise = skin.ridge - skin.eaves
  const isGable = roof.form === 'satteldach' && alongX !== (roof.firstrichtung === 'x')
  if (isGable) return rise * rule.giebel_anteil
  const steep = rule.dach.filter((d) => skin.slope > d.ueber).sort((x, y) => y.ueber - x.ueber)[0]
  return rise * (steep?.anteil ?? 0)
}

function outsideParts({ aussen: { terrassen, treppen, nebengebaeude } }: House) {
  return [
    ...terrassen.map((t) => ({ name: t.name, outline: t.umriss, top: t.hoehe_ok })),
    ...treppen.map((t) => ({ name: t.id, outline: strip(t.von, t.bis, t.breite), top: Math.max(t.hoehe_von, t.hoehe_bis) })),
    ...nebengebaeude.map((b) => ({ name: b.name, outline: b.umriss, top: b.hoehe_ok + b.hoehe + b.dachstaerke })),
  ]
}

function setbackReserve({ terrain, measured, plot }: World, house: House, rule: Setback, line: Vec2[] | undefined): Measured {
  const skin = roofSkin(house)
  if (!skin) return unknown(texts.noRoof)
  if (overhangs(house.dach!).largest > rule.ueberstand_bis) return unknown(texts.wideOverhang(rule.ueberstand_bis))
  const boundary = line ?? plot.grundstueck.grenze
  const parts = outsideParts(house)
  const all = [...house.geschosse.map((g) => g.umriss), ...parts.map((p) => p.outline)].flat()
  if (!all.every((p) => measured(houseToWorld(house.lage, p)))) return unknown(texts.terrainNotMeasured)
  // Those that rise too much over the ground at one of their corners.
  const high = parts.filter(({ outline, top }) => outline.some((p) => house.lage.ok_eg_nn + top - terrain(houseToWorld(house.lage, p)) > rule.aussen_bis + 1e-6))
  /** Free depth minus needed depth; `height` is that of the wall's upper edge over the ground floor. */
  const reserve = ([from, to]: [Vec2, Vec2], outward: 1 | -1, upper: number) => {
    const top = house.lage.ok_eg_nn + upper
    const [a, b] = [houseToWorld(house.lage, from), houseToWorld(house.lage, to)]
    // Nothing of the wall shows above the ground.
    if (top <= Math.min(terrain(a), terrain(b))) return Infinity
    const height = top - (terrain(a) + terrain(b)) / 2
    const width = distance(a, b)
    const least = rule.schmale_wand && width <= rule.schmale_wand.bis + 1e-6 ? rule.schmale_wand.mindestens : rule.mindestens
    const out: Vec2 = [(outward * (b[1] - a[1])) / width, (-outward * (b[0] - a[0])) / width]
    return freeDepth([a, b], out, boundary) - Math.max(least, rule.faktor * height)
  }
  const smallest = (outline: Vec2[], height: (side: [Vec2, Vec2]) => number) =>
    Math.min(...edges(corners(outline)).map((side) => reserve(side, signedArea(outline) > 0 ? 1 : -1, height(side))))
  const topOf = (storey: Storey) => (side: [Vec2, Vec2]) =>
    storeyAbove(house, storey)?.hoehe_ok ?? skin.eaves + roofShare(skin, side, house, rule)
  const value = Math.min(...house.geschosse.map((g) => smallest(g.umriss, topOf(g))))
  if (value === Infinity) return unknown(texts.underground)
  // The front and cheeks of a dormer, as if they were walls from the ground up. Its back lies in the roof.
  const raised = dormers(house).map((d) => {
    const isBack = (side: [Vec2, Vec2]) => side.every((p) => d.outline.slice(2).some((q) => distance(p, q) < 1e-6))
    return { name: d.id, value: smallest(d.outline, (side) => (isBack(side) ? -Infinity : d.ceiling + house.dach!.dicke)) }
  })
  const outside = [...high.map((h) => ({ name: h.name, value: smallest(h.outline, () => h.top) })), ...raised].sort((a, b) => a.value - b.value)[0]
  return { ...known(value), ...(outside && { outside }) }
}

/** The value of a rule for this house. `setback` and `line` belong to `abstandsflaeche_reserve`. */
export function measure(world: World, name: MeasureName, setback?: Setback, line?: Vec2[]): Measured {
  const { house, plot, terrain, measured } = world
  if (!house) return unknown(texts.noHouse)
  const { dach } = house
  const skin = roofSkin(house)
  const sealed = (parts: Part[]) => unionArea(parts.flatMap((part) => outlines(house, part)!))
  const plotArea = Math.abs(signedArea(plot.grundstueck.grenze))
  const base = corners(house.geschosse[0]!.umriss).map((p) => houseToWorld(house.lage, p))
  const ground = () => base.map((p) => terrain(p) - house.lage.ok_eg_nn)
  const zero = {
    nn: () => -house.lage.ok_eg_nn,
    eg: () => 0,
    tief: () => Math.min(...ground()),
    mittel: () => ground().reduce((sum, z) => sum + z, 0) / ground().length,
    hoch: () => Math.max(...ground()),
  }
  const height = (level: 'eaves' | 'ridge', over: keyof typeof zero) => {
    if (!skin) return unknown(texts.noRoof)
    if (over !== 'nn' && over !== 'eg' && !base.every(measured)) return unknown(texts.terrainNotMeasured)
    return known(skin[level] - zero[over]())
  }
  const size = () => {
    const box = bounds(house.geschosse.flatMap((g) => g.umriss))
    return [box.maxX - box.minX, box.maxY - box.minY].sort((a, b) => b - a) as [number, number]
  }

  switch (name) {
    case 'grundflaeche_haus': return known(sealed(['haus']))
    case 'grundflaeche_mit_terrassen': return known(sealed(ALL_SEALED))
    case 'grz_haus': return known(sealed(['haus']) / plotArea)
    case 'grz_mit_terrassen': return known(sealed(ALL_SEALED) / plotArea)
    case 'erdgeschoss_nn': return known(house.lage.ok_eg_nn)
    case 'traufhoehe_nn': return height('eaves', 'nn')
    case 'traufhoehe_ueber_eg': return height('eaves', 'eg')
    case 'traufhoehe_ueber_gelaende_tief': return height('eaves', 'tief')
    case 'traufhoehe_ueber_gelaende_mittel': return height('eaves', 'mittel')
    case 'traufhoehe_ueber_gelaende_hoch': return height('eaves', 'hoch')
    case 'firsthoehe_nn': return height('ridge', 'nn')
    case 'firsthoehe_ueber_eg': return height('ridge', 'eg')
    case 'firsthoehe_ueber_gelaende_tief': return height('ridge', 'tief')
    case 'firsthoehe_ueber_gelaende_mittel': return height('ridge', 'mittel')
    case 'firsthoehe_ueber_gelaende_hoch': return height('ridge', 'hoch')
    case 'dachneigung': return skin ? known(skin.slope) : unknown(texts.noRoof)
    case 'kniestock': return dach ? known(dach.kniestock) : unknown(texts.noRoof)
    case 'dachueberstand': return dach ? known(overhangs(dach).largest) : unknown(texts.noRoof)
    case 'dachform': return dach ? known(dach.form) : unknown(texts.noRoof)
    case 'dachdeckung': return dach ? (dach.deckung ? known(dach.deckung) : unknown(texts.noCovering)) : unknown(texts.noRoof)
    case 'geschosse': return known(house.geschosse.length)
    case 'vollgeschosse': {
      const open = house.geschosse.filter((g) => g.vollgeschoss === undefined)
      return open.length ? unknown(texts.storeysNotMarked(open.map((g) => g.name))) : known(house.geschosse.filter((g) => g.vollgeschoss).length)
    }
    case 'hauslaenge': return known(size()[0])
    case 'hausbreite': return known(size()[1])
    case 'grenzabstand': return known(boundaryDistance(house, plot.grundstueck.grenze))
    case 'abstandsflaeche_reserve': return setback ? setbackReserve(world, house, setback, line) : unknown(texts.noSetback)
  }
}

/** A value with its unit; three decimals only where two would hide something. */
export function formatMeasure(value: number | string, unit: Unit): string {
  if (typeof value === 'string') return (texts.compare.forms as Record<string, string>)[value] ?? value
  const whole = Math.abs(value - Math.round(value)) < 0.0005
  const digits = unit === '°' || unit === '' ? (whole ? 0 : Math.abs(value * 100 - Math.round(value * 100)) < 0.05 ? 2 : 3) : Math.abs(value * 100 - Math.round(value * 100)) < 0.05 ? 2 : 3
  return `${format(value, digits)}${unit === '°' || unit === '' ? unit : ` ${unit}`}`
}
