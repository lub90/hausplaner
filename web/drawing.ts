import { clearSpans, furnitureGaps, heightSpans, type Gaps, type Span } from '../kern/dimensions.ts'
import { furnitureOutline } from '../kern/furniture.ts'
import { floorPlan, type FloorPlan, type PlanStair } from '../kern/plan.ts'
import { along, bounds, contains, distance, middle, overlap, strip, textTurn, type Vec2 } from '../kern/plane.ts'
import type { Furniture, House, Storey } from '../kern/schema.ts'
import { format } from '../kern/texts.ts'
import { texts } from './texts.ts'

// A floor plan as shapes in pixels. Putting them on the page is up to web/planview.ts.

export interface PlanModel {
  storey: Storey
  plan: FloorPlan
  clear: Span[]
  heights: (Span & { height: number })[]
  gaps: (id: string) => Gaps
}

/** Asks only once for each piece of furniture. */
function remembered(find: (id: string) => Gaps): (id: string) => Gaps {
  const known = new Map<string, Gaps>()
  return (id) => {
    const gaps = known.get(id) ?? find(id)
    known.set(id, gaps)
    return gaps
  }
}

export const planModel = (house: House, storey: Storey): PlanModel => {
  const plan = floorPlan(house, storey)
  return { storey, plan, clear: clearSpans(house, storey), heights: heightSpans(house, storey, plan.heights), gaps: remembered(furnitureGaps(house, storey)) }
}

/** Pixels per metre, and the pixel of the house's origin. */
export interface View {
  scale: number
  x: number
  y: number
}

export interface Options {
  /** Of the page, in pixels. */
  size: [number, number]
  chosen: string | null
  allFurniture: boolean
  heights: boolean
  /** In house coordinates; heading in degrees, counterclockwise from +x. */
  viewer: { at: Vec2; heading: number } | null
}

/** Classes in web/style.css. */
type Look = 'floor' | 'wall' | 'low' | 'opening' | 'raised' | 'stair' | 'covered' | 'furniture' | 'chosen' | 'height1' | 'height2' | 'clear' | 'gap' | 'outer' | 'room' | 'viewer' | 'sign'

export type Shape =
  | { kind: 'path'; look: Look; lines: Vec2[][]; closed: boolean }
  | { kind: 'text'; look: Look; text: string; at: Vec2; turn: number; size: number }

const MIN_SCALE = 5
const MAX_SCALE = 1500
/** Room around the house: for its outer dimensions, and for the bars at the top and at the bottom. */
const MARGIN = { side: 88, top: 140, bottom: 210 }
/** Rows of outer dimensions, in pixels from the house. The sizes of openings stand between the house and the first. */
const ROWS = [38, 62]
const TEXT = 13
const SMALL = 11
/** Longer names never fit. */
const LONGEST = 60
/** With so many texts no free place is left, and looking for one would make moving the plan slow. */
const MOST = 400

export const toPixel = ({ scale, x, y }: View, p: Vec2): Vec2 => [x + p[0] * scale, y - p[1] * scale]
export const toHouse = ({ scale, x, y }: View, p: Vec2): Vec2 => [(p[0] - x) / scale, (y - p[1]) / scale]

const limited = (scale: number) => Math.min(MAX_SCALE, Math.max(MIN_SCALE, scale))

/** Shows the whole storey. */
export function fit({ minX, maxX, minY, maxY }: FloorPlan['box'], [width, height]: [number, number]): View {
  const scale = limited(Math.min((width - 2 * MARGIN.side) / (maxX - minX), (height - MARGIN.top - MARGIN.bottom) / (maxY - minY)))
  return {
    scale,
    x: width / 2 - ((minX + maxX) / 2) * scale,
    y: (height + MARGIN.top - MARGIN.bottom) / 2 + ((minY + maxY) / 2) * scale,
  }
}

/** The place under the mouse stays where it is. */
export function zoom(view: View, factor: number, at: Vec2): View {
  const scale = limited(view.scale * factor)
  const [x, y] = toHouse(view, at)
  return { scale, x: at[0] - x * scale, y: at[1] + y * scale }
}

/** The furniture at a place; of several the one drawn last, which lies on top. */
export const furnitureAt = (storey: Storey, p: Vec2): string | null => inDrawingOrder(storey).findLast((f) => contains(furnitureOutline(f), p))?.id ?? null

/** Higher things lie on top of lower ones. */
const inDrawingOrder = ({ moebel }: Storey): Furniture[] => moebel.toSorted((a, b) => a.unterkante + a.hoehe - b.unterkante - b.hoehe)

/** A name that fits on the page, however long it is in the file. */
export const short = (name: string) => {
  // Cut roughly first: splitting an endless name takes time at every drawing.
  const letters = [...name.slice(0, 4 * LONGEST).replace(/\s+/g, ' ')]
  return letters.length > LONGEST ? `${letters.slice(0, LONGEST).join('')}…` : letters.join('')
}

class Drawing {
  readonly shapes: Shape[] = []
  readonly #labels: Shape[] = []
  readonly #taken: { area: Vec2[]; box: ReturnType<typeof bounds>; upright: boolean }[] = []
  readonly #view: View
  readonly #size: [number, number]
  /** Numbers on the page that have no room. */
  hidden = 0

  constructor(view: View, size: [number, number]) {
    this.#view = view
    this.#size = size
  }
  /** Nothing of it can be seen; the rest of the page is drawn often, so it matters. */
  #outside(points: Vec2[]): boolean {
    const { minX, maxX, minY, maxY } = bounds(points)
    return maxX < 0 || maxY < 0 || minX > this.#size[0] || minY > this.#size[1]
  }
  px = (p: Vec2) => toPixel(this.#view, p)

  /** Points in house coordinates. */
  path(look: Look, lines: Vec2[][], closed = false) {
    this.pixels(look, lines.map((line) => line.map(this.px)), closed)
  }
  pixels(look: Look, lines: Vec2[][], closed = false) {
    if (lines.length && !this.#outside(lines.flat())) this.shapes.push({ kind: 'path', look, lines, closed })
  }
  /** Writes lines of text at the first of the places that is free; false when there is none. */
  write(look: Look, content: string[], places: Vec2[], { turn = 0, size = TEXT } = {}): boolean {
    const [width, height] = this.#size
    // Wider than most letters are, so that texts never touch.
    const half = (Math.max(...content.map((t) => t.length)) * size * 0.6) / 2 + 2
    const angle = (turn * Math.PI) / 180
    const [c, s] = [Math.cos(angle), Math.sin(angle)]
    if (this.#taken.length >= MOST) return false
    // Then its box is the text itself, and comparing boxes is enough.
    const upright = turn % 90 === 0
    for (const at of places) {
      const area = strip([at[0] - c * half, at[1] - s * half], [at[0] + c * half, at[1] + s * half], content.length * size * 1.25)
      const box = bounds(area)
      if (box.minX < 0 || box.minY < 0 || box.maxX > width || box.maxY > height) continue
      const free = this.#taken.every(({ area: other, box: b, upright: u }) => b.minX >= box.maxX || b.maxX <= box.minX || b.minY >= box.maxY || b.maxY <= box.minY || (!(upright && u) && !overlap(area, other)))
      if (!free) continue
      this.#taken.push({ area, box, upright })
      content.forEach((text, i) => {
        const down = (i - (content.length - 1) / 2) * size * 1.25
        this.#labels.push({ kind: 'text', look, text, at: [at[0] - s * down, at[1] + c * down], turn, size })
      })
      return true
    }
    return false
  }
  /** Like `write`, for texts with numbers about the thing at `of`: one without room is counted. */
  need(look: Look, of: Vec2, content: string[], places: Vec2[], how = {}): boolean {
    const done = this.write(look, content, places, how)
    if (!done && !this.#outside([of])) this.hidden++
    return done
  }
  /** A dimension in pixels: line, ticks at both ends, number beside it. */
  dimension(look: Look, a: Vec2, b: Vec2, length: number) {
    const long = distance(a, b)
    if (this.#outside([a, b])) return
    if (long < 1) {
      this.hidden++
      return
    }
    const [dx, dy] = [(b[0] - a[0]) / long, (b[1] - a[1]) / long]
    const tick = ([x, y]: Vec2): Vec2[] => [[x - (dx - dy) * 4, y - (dy + dx) * 4], [x + (dx - dy) * 4, y + (dy + dx) * 4]]
    this.pixels(look, [[a, b], tick(a), tick(b)])
    const turn = textTurn(a, b)
    const up: Vec2 = [Math.sin((turn * Math.PI) / 180), -Math.cos((turn * Math.PI) / 180)]
    const beside = (t: number, off: number): Vec2 => [a[0] + dx * long * t + up[0] * off, a[1] + dy * long * t + up[1] * off]
    const places = [9, -9].flatMap((off) => [0.5, 0.35, 0.65, 0.2, 0.8].map((t) => beside(t, off)))
    if (!this.write(look, [format(length)], places, { turn }) && !this.#outside([beside(0.5, 0)])) this.hidden++
  }
  span(look: Look, { from, to, length }: Span) {
    this.dimension(look, this.px(from), this.px(to), length)
  }
  /** Texts last, so that no line crosses them. */
  finish = () => ({ shapes: [...this.shapes, ...this.#labels], hidden: this.hidden })
}

const around = ([x, y]: Vec2, step: number): Vec2[] => [[x, y], [x, y - step], [x, y + step], [x, y - 2 * step], [x, y + 2 * step], [x - 2 * step, y], [x + 2 * step, y]]

function drawStair(d: Drawing, { outline, landing, treads, walk, covered }: PlanStair) {
  if (landing) d.path(covered ? 'covered' : 'stair', [landing], true)
  if (covered) return d.path('covered', [outline], true)
  d.path('stair', [outline], true)
  const [a, b] = [d.px(walk[0]), d.px(walk[1])]
  const angle = Math.atan2(b[1] - a[1], b[0] - a[0])
  const barb = (turn: number): Vec2 => [b[0] - Math.cos(angle + turn) * 8, b[1] - Math.sin(angle + turn) * 8]
  d.path('stair', treads)
  d.pixels('stair', [[a, b], [barb(0.5), b, barb(-0.5)]])
}

function drawOpenings(d: Drawing, { openings }: FloorPlan) {
  for (const { ends, thickness, art, cut } of openings) {
    const [a, b, c, e] = strip(...ends, thickness) as [Vec2, Vec2, Vec2, Vec2]
    if (!cut) d.path('raised', [[a, b, c, e]], true)
    else if (art === 'fenster') d.path('opening', [[a, b], [e, c], [...ends]])
    else if (art === 'tuer') d.path('opening', [[a, b], [e, c]])
  }
}

function drawOuterDimensions(d: Drawing, { dimensions, box }: FloorPlan) {
  const [left, bottom] = d.px([box.minX, box.minY])
  const [right, top] = d.px([box.maxX, box.maxY])
  for (const { side, row, points } of dimensions) {
    const off = ROWS[row]!
    const flat = side === 'south' || side === 'north'
    const place = (p: number): Vec2 => (flat ? [d.px([p, 0])[0], side === 'south' ? bottom + off : top - off] : [side === 'west' ? left - off : right + off, d.px([0, p])[1]])
    points.slice(1).forEach((p, i) => d.dimension('outer', place(points[i]!), place(p), p - points[i]!))
  }
}

/** North arrow and scale bar at the edge of the page. */
function drawSigns(d: Drawing, { north }: FloorPlan, view: View, [width, height]: [number, number]) {
  const [x, y] = [width - 40, height - 150]
  const tip = (length: number, turn = 0): Vec2 => {
    const angle = Math.atan2(-north[1], north[0]) + turn
    return [x + Math.cos(angle) * length, y + Math.sin(angle) * length]
  }
  d.pixels('sign', [[tip(-16), tip(16)], [tip(8, 0.6), tip(16), tip(8, -0.6)]])
  d.write('sign', [texts.planNorth], [tip(27)])
  const length = [0.05, 0.1, 0.2, 0.5, 1, 2, 5, 10, 20, 50].find((l) => l * view.scale >= 50) ?? 50
  const [from, to]: Vec2[] = [[width - 30 - length * view.scale, height - 100], [width - 30, height - 100]]
  d.pixels('sign', [[from!, to!], [[from![0], from![1] - 4], [from![0], from![1] + 4]], [[to![0], to![1] - 4], [to![0], to![1] + 4]]])
  d.write('sign', [texts.planMetres(format(length, length < 1 ? 2 : 0))], [[(from![0] + to![0]) / 2, from![1] - 10]])
}

/** What comes first gets its text first, so the order of the texts is their importance. */
export function drawPlan({ storey, plan, clear, heights, gaps }: PlanModel, view: View, options: Options): { shapes: Shape[]; hidden: number } {
  const d = new Drawing(view, options.size)
  d.path('floor', [plan.outline], true)
  for (const stair of plan.stairs) drawStair(d, stair)
  const furniture = inDrawingOrder(storey)
  for (const f of furniture) {
    const [a, b, c, e] = furnitureOutline(f) as [Vec2, Vec2, Vec2, Vec2]
    const look = f.id === options.chosen ? 'chosen' : 'furniture'
    d.path(look, [[a, b, c, e]], true)
    // A line along the back tells how it is turned.
    d.path(look, [[along(e, a, 0.12), along(c, b, 0.12)]])
  }
  d.path('low', plan.lowWalls, true)
  d.path('wall', plan.walls, true)
  drawOpenings(d, plan)
  const looks = { 1: 'height1', 2: 'height2' } as const
  const lookOf = (height: number): Look => looks[height as 1 | 2]
  if (options.heights) for (const { height, line } of plan.heights) d.path(lookOf(height), [line])
  if (options.viewer) {
    const { at, heading } = options.viewer
    const [x, y] = d.px(at)
    const point = (turn: number, length: number): Vec2 => [x + Math.cos(((heading + turn) * Math.PI) / 180) * length, y - Math.sin(((heading + turn) * Math.PI) / 180) * length]
    d.pixels('viewer', [[point(0, 16), point(140, 10), point(180, 5), point(-140, 10)]], true)
  }

  drawSigns(d, plan, view, options.size)
  const gapsOf = (id: string) => Object.values(gaps(id)).filter((s) => s !== null && s.length >= 0.005) as Span[]
  if (options.chosen !== null) for (const s of gapsOf(options.chosen)) d.span('gap', s)
  for (const s of clear) d.span('clear', s)
  if (options.heights) for (const s of heights) d.span(lookOf(s.height), s)
  drawOuterDimensions(d, plan)
  for (const { name, floor, at } of plan.rooms) d.need('room', d.px(at), [short(name), texts.planArea(format(floor))], around(d.px(at), 18))
  for (const f of furniture.toReversed()) {
    const size = `${format(f.breite)} × ${format(f.tiefe)}`
    const places = around(d.px(f.ort), 15)
    if (!d.need('furniture', d.px(f.ort), [short(f.name), size], places, { size: SMALL })) d.write('furniture', [short(f.name)], places, { size: SMALL })
  }
  if (options.allFurniture) for (const f of furniture) if (f.id !== options.chosen) for (const s of gapsOf(f.id)) d.span('gap', s)
  if (options.heights) {
    for (const { height, line } of plan.heights) {
      const [a, b] = [d.px(line[0]), d.px(line[1])]
      const turn = textTurn(a, b)
      d.write(lookOf(height), [texts.planHeight(height)], [0.5, 0.7, 0.3, 0.85].map((t) => along(a, b, t)), { turn, size: SMALL })
    }
  }
  for (const { outline, covered, steps, rise, run } of plan.stairs) {
    if (!covered) d.need('stair', d.px(middle(outline)), [texts.planStair(steps, format(rise * 100, 1), format(run * 100, 1))], around(d.px(middle(outline)), 14), { size: SMALL })
  }
  for (const { ends, width, height, sill, art, thickness } of plan.openings) {
    const [a, b] = [d.px(ends[0]), d.px(ends[1])]
    const turn = textTurn(a, b)
    const off = (thickness * view.scale) / 2 + 9
    const [c, s] = [Math.cos((turn * Math.PI) / 180), Math.sin((turn * Math.PI) / 180)]
    const [x, y] = middle([a, b])
    const text = `${format(width)} × ${format(height)}${art === 'fenster' ? ` ${texts.planSill(format(sill))}` : ''}`
    d.need('opening', [x, y], [text], [[x + s * off, y - c * off], [x - s * off, y + c * off]], { turn, size: SMALL })
  }
  return d.finish()
}
