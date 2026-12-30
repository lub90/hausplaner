import { join } from 'node:path'
import PDFDocument from 'pdfkit'
import { livingAreas } from '../kern/living.ts'
import { floorPlan, type Dimension, type FloorPlan, type PlanOpening, type PlanRoom, type PlanStair } from '../kern/plan.ts'
import { along, contains, distance, edges, middle, strip, type Vec2 } from '../kern/plane.ts'
import type { House } from '../kern/schema.ts'
import { exact, format } from '../kern/texts.ts'
import { UserError } from './git.ts'
import { oneLine } from './print.ts'
import { texts } from './texts.ts'

export const SCALES = [100, 50] as const
export type Scale = (typeof SCALES)[number]

export interface PlanInfo {
  project: string
  variant: string
  state: string
  date: Date
  confidential: boolean
}

const printable = (text: string) => {
  const letters = [...oneLine(text)]
  return letters.length > LONGEST ? `${letters.slice(0, LONGEST).join('')}…` : letters.join('')
}

type Doc = InstanceType<typeof PDFDocument>

const FONTS = join(import.meta.dirname, '..', 'node_modules', 'dejavu-fonts-ttf', 'ttf')
/** Everything on paper is measured in millimetres. */
const MM = 72 / 25.4
const A3 = [420, 297] as const
const MARGIN = 10
/** Height of the title block. */
const BLOCK = 36
/** Distance of the rows of dimensions from the house. */
const ROWS = [11, 18] as const
const AROUND = ROWS[1] + 4
/** More of a name never fits on the paper, and measuring endless ones would take all memory. */
const LONGEST = 200
/** So many texts leave no free places anyway, and looking for them would take minutes. */
const MOST = 300
const INK = '#000'
const WALL = '#8a8a8a'
const labels = texts.plan

/** Draws in millimetres from the top left corner of the page. */
class Sheet {
  readonly doc: Doc
  readonly width: number
  readonly height: number
  /** Places of texts that others must not cover, as rectangles. */
  readonly #taken: Vec2[][] = []

  constructor(doc: Doc, width: number, height: number) {
    this.doc = doc
    this.width = width
    this.height = height
  }

  line(points: Vec2[], width = 0.13, dash?: [number, number]) {
    this.#trace(points)
    this.#pen(width, dash).stroke(INK)
  }
  area(rings: Vec2[][], fill: string, width = 0.25) {
    if (!rings.length) return
    for (const ring of rings) {
      this.#trace(ring)
      this.doc.closePath()
    }
    this.#pen(width).fillAndStroke(fill, INK, 'even-odd')
  }
  /** One line of text around a point; smaller, then cut off, when it is wider than `max`. */
  text(content: string, [x, y]: Vec2, size: number, { align = 'center', bold = false, turn = 0, max = Infinity, clear = false }: { align?: 'left' | 'center'; bold?: boolean; turn?: number; max?: number; clear?: boolean } = {}) {
    const { doc } = this
    let line = printable(content)
    doc.font(bold ? 'bold' : 'normal')
    const wide = (s: number, text = line) => doc.fontSize(s).widthOfString(text) / MM
    let points = Math.max(Math.min(size, (size * max) / wide(size)), Math.min(size, 5))
    if (wide(points) > max + 0.01) {
      const letters = [...line]
      while (letters.length && wide(points, `${letters.join('')}…`) > max) letters.pop()
      line = `${letters.join('')}…`
    }
    const width = wide(points)
    doc.save().translate(x * MM, y * MM).rotate(turn)
    // Lines behind the text would make it hard to read.
    if (clear) doc.rect((-width / 2 - 0.4) * MM, -points * 0.62, (width + 0.8) * MM, points * 1.24).fill('#fff')
    doc.fillColor(INK).text(line, align === 'center' ? (-width * MM) / 2 : 0, -points * 0.58, { lineBreak: false })
    doc.restore()
  }
  textWidth(content: string, size: number) {
    return this.doc.font('normal').fontSize(size).widthOfString(printable(content)) / MM
  }
  /** The rectangle that a text centred at a point covers. */
  textArea(content: string, [x, y]: Vec2, size: number, turn = 0): Vec2[] {
    const angle = (turn * Math.PI) / 180
    const half = this.textWidth(content, size) / 2 + 0.3
    return strip([x - Math.cos(angle) * half, y - Math.sin(angle) * half], [x + Math.cos(angle) * half, y + Math.sin(angle) * half], (size / MM) * 0.95)
  }
  isFree(area: Vec2[]) {
    return this.#taken.length > MOST || !this.#taken.some((other) => overlap(area, other))
  }
  take(area: Vec2[]) {
    this.#taken.push(area)
  }
  #trace([first, ...rest]: Vec2[]) {
    this.doc.moveTo(first![0] * MM, first![1] * MM)
    for (const [x, y] of rest) this.doc.lineTo(x * MM, y * MM)
  }
  #pen(width: number, dash?: [number, number]) {
    this.doc.lineWidth(width * MM).lineJoin('miter')
    return dash ? this.doc.dash(dash[0] * MM, { space: dash[1] * MM }) : this.doc.undash()
  }
}

/** Whether two rectangles cover each other: there is no side with one of them before it and the other behind. */
function overlap(a: Vec2[], b: Vec2[]): boolean {
  return ![...edges(a), ...edges(b)].some(([p, q]) => {
    const across = (r: Vec2) => (q[0] - p[0]) * (r[1] - p[1]) - (q[1] - p[1]) * (r[0] - p[0])
    const [one, two] = [a.map(across), b.map(across)]
    return Math.max(...one) <= Math.min(...two) || Math.max(...two) <= Math.min(...one)
  })
}

/** Lying if it fits, else upright; null if neither does. */
function pageFor({ box }: FloorPlan, scale: Scale): readonly [number, number] | null {
  const wide = ((box.maxX - box.minX) * 1000) / scale + 2 * AROUND
  const high = ((box.maxY - box.minY) * 1000) / scale + 2 * AROUND
  const [long, short] = A3
  return ([[long, short], [short, long]] as const).find(([w, h]) => wide <= w - 2 * MARGIN && high <= h - 2 * MARGIN - BLOCK) ?? null
}

/** Degrees that turn a text along a→b on paper, always readable from below or from the right. */
function textTurn([ax, ay]: Vec2, [bx, by]: Vec2): number {
  const degrees = (Math.atan2(by - ay, bx - ax) * 180) / Math.PI
  return degrees > 89.9 ? degrees - 180 : degrees <= -90.1 ? degrees + 180 : degrees
}

type Place = (p: Vec2) => Vec2
/** A point on paper beside a→b. */
function beside(a: Vec2, b: Vec2, away: number): Vec2 {
  const [m, length] = [along(a, b, 0.5), distance(a, b)]
  return [m[0] + ((a[1] - b[1]) / length) * away, m[1] + ((b[0] - a[0]) / length) * away]
}

function drawOpening(sheet: Sheet, place: Place, outline: Vec2[], o: PlanOpening, scale: Scale) {
  const [a, b] = o.ends.map(place) as [Vec2, Vec2]
  const half = (o.thickness * 1000) / scale / 2
  const parallel = (away: number): [Vec2, Vec2] => {
    const [m, n] = [along(a, b, 0.5), beside(a, b, away)]
    const by = (p: Vec2): Vec2 => [p[0] + n[0] - m[0], p[1] + n[1] - m[1]]
    return [by(a), by(b)]
  }
  const [near, far] = [parallel(half), parallel(-half)]
  if (!o.cut) sheet.line([...near, far[1], far[0], near[0]], 0.13, [1, 0.8])
  else {
    for (const face of [near, far]) sheet.line(face, 0.13, o.art === 'durchgang' ? [1, 0.8] : undefined)
    if (o.art === 'fenster') sheet.line([a, b])
  }
  const paperOutline = outline.map(place)
  const outside = contains(paperOutline, beside(a, b, half + 1)) ? -1 : 1
  const turn = textTurn(a, b)
  const texts = [labels.opening(exact(o.width), exact(o.height)), ...(o.art === 'fenster' ? [labels.sill(exact(o.sill))] : [])]
  // Whichever side it is, the size stands above the sill.
  const [m, angle] = [along(a, b, 0.5), (turn * Math.PI) / 180]
  const placed = (side: number, shift: number) => {
    const out = beside(a, b, side)
    const upwards = (out[0] - m[0]) * Math.sin(angle) - (out[1] - m[1]) * Math.cos(angle) > 0
    return (upwards ? texts.toReversed() : texts).map((text, i) => {
      const at = beside(a, b, side * (half + 1.6 + (i + shift) * 2.2))
      return { text, at, area: sheet.textArea(text, at, 5, turn) }
    })
  }
  // Outside the house there is more room, but the dimensions begin soon; so next to another text it goes inside.
  const [close, any] = [[0, 1], [0, 1, 2, 3, 4, 5]]
  const choices = [...close.map((n) => placed(outside, n)), ...any.map((n) => placed(-outside, n)), ...any.map((n) => placed(outside, n))]
  for (const { text, at, area } of choices.find((c) => c.every((t) => sheet.isFree(t.area))) ?? choices[0]!) {
    sheet.take(area)
    sheet.text(text, at, 5, { turn })
  }
}

function drawStair(sheet: Sheet, place: Place, s: PlanStair) {
  if (s.landing) sheet.line([...s.landing, s.landing[0]!].map(place), s.covered ? 0.13 : undefined, s.covered ? [1, 0.8] : undefined)
  if (s.covered) return sheet.line([...s.outline, s.outline[0]!].map(place), 0.13, [1, 0.8])
  sheet.line([...s.outline, s.outline[0]!].map(place))
  for (const tread of s.treads) sheet.line(tread.map(place))
  const [a, b] = s.walk.map(place) as [Vec2, Vec2]
  sheet.line([a, b], 0.2)
  const length = distance(a, b)
  const back = along(b, a, Math.min(2.5 / length, 1))
  const across: Vec2 = [((b[1] - a[1]) / length) * 1, ((a[0] - b[0]) / length) * 1]
  sheet.line([[back[0] + across[0], back[1] + across[1]], b, [back[0] - across[0], back[1] - across[1]]], 0.2)
  const text = labels.stair(s.steps, format(s.rise * 100, 1), format(s.run * 100, 1))
  sheet.take(sheet.textArea(text, along(a, b, 0.5), 5, textTurn(a, b)))
  sheet.text(text, along(a, b, 0.5), 5, { turn: textTurn(a, b), clear: true })
}

function drawRoom(sheet: Sheet, place: Place, room: PlanRoom, scale: Scale) {
  const { name, floor, living, size } = room
  const lines = [
    `${format(floor)} m²`,
    ...(living === null ? [labels.livingUnclear] : Math.abs(living - floor) > 0.005 ? [labels.living(format(living))] : []),
    ...(size ? [labels.size(exact(size[0]), exact(size[1]))] : []),
  ]
  // Text sizes shrink with the free circle, down to what can still be read.
  const free = (room.radius * 1000) / scale
  const reach = (points: number) => Math.hypot(Math.max(sheet.textWidth(name, points * 1.15), ...lines.map((l) => sheet.textWidth(l, points))) / 2, ((lines.length + 1) * points * 0.45) / 2)
  const points = Math.max(4.5, Math.min(8, (8 * free) / reach(8)))
  const [x, y] = place(room.at)
  const step = points * 0.45
  const top = y - (lines.length * step) / 2
  const max = Math.max(2 * free, 12)
  sheet.take(strip([x - Math.min(max, sheet.textWidth(name, points * 1.2)) / 2, top], [x + Math.min(max, sheet.textWidth(name, points * 1.2)) / 2, top], step))
  sheet.text(name, [x, top], points * 1.15, { bold: true, max })
  lines.forEach((line, i) => {
    sheet.take(sheet.textArea(line, [x, top + (i + 1) * step], points))
    sheet.text(line, [x, top + (i + 1) * step], points)
  })
}

/** Beside its line, where no wall, stair or other text is. Without such a place only if it has to be. */
function drawClearHeight(sheet: Sheet, place: Place, plan: Omit<FloorPlan, 'heights'>, { height, line }: FloorPlan['heights'][number], needed: boolean): boolean {
  const [a, b] = line.map(place) as [Vec2, Vec2]
  const turn = textTurn(a, b)
  const text = labels.clearHeight(height)
  const walls = [...plan.walls, ...plan.lowWalls].map((ring) => ring.map(place))
  const stairs = plan.stairs.flatMap((s) => [s.outline, ...(s.landing ? [s.landing] : [])]).map((ring) => ring.map(place))
  const margin = sheet.textWidth(text, 5) / 2 / distance(a, b)
  const at = (t: number): Vec2 => {
    const [x, y] = along(a, b, t)
    return turn === 0 ? [x, y - 1.3] : [x - 1.3, y]
  }
  const free = (area: Vec2[]) => {
    const [p, q, r, s] = area as [Vec2, Vec2, Vec2, Vec2]
    const steps = Array.from({ length: 41 }, (_, i) => i / 40)
    // Holes of a ring of walls are rings as well: inside an even number of rings is no wall.
    const inWall = (point: Vec2) => walls.filter((ring) => contains(ring, point)).length % 2 === 1
    return sheet.isFree(area) && !stairs.some((stair) => overlap(area, stair)) && !steps.some((t) => [along(p, q, t), along(s, r, t)].some(inWall))
  }
  const places = Array.from({ length: 39 }, (_, i) => 0.12 + i * 0.02)
  const found = places.find((n) => n >= margin && n <= 1 - margin && free(sheet.textArea(text, at(n), 5, turn)))
  if (found === undefined && !needed) return false
  const t = found ?? places[0]!
  sheet.take(sheet.textArea(text, at(t), 5, turn))
  sheet.text(text, at(t), 5, { turn })
  return true
}

/** Around dormers there are many short lines. Each height is named at least once, even without a free place. */
function drawClearHeights(sheet: Sheet, place: Place, { heights, ...plan }: FloorPlan) {
  const lines = heights.toSorted((a, b) => distance(...b.line) - distance(...a.line))
  const named = new Set(lines.filter((clear) => drawClearHeight(sheet, place, plan, clear, false)).map((clear) => clear.height))
  for (const clear of lines) {
    if (named.has(clear.height)) continue
    drawClearHeight(sheet, place, plan, clear, true)
    named.add(clear.height)
  }
}

function drawDimension(sheet: Sheet, place: Place, { box }: FloorPlan, { side, row, points }: Dimension) {
  const flat = side === 'south' || side === 'north'
  const away = ROWS[row]!
  const [corner, opposite] = [place([box.minX, box.minY]), place([box.maxX, box.maxY])]
  const fixed = { south: corner[1] + away, north: opposite[1] - away, west: corner[0] - away, east: opposite[0] + away }[side]
  const at = (v: number): Vec2 => (flat ? [place([v, 0])[0], fixed] : [fixed, place([0, v])[1]])
  const ends = points.map(at)
  sheet.line([ends[0]!, ends.at(-1)!])
  for (const [x, y] of ends) {
    sheet.line([[x - 0.8, y + 0.8], [x + 0.8, y - 0.8]], 0.25)
    sheet.line(flat ? [[x, y - 1.5], [x, y + 1.5]] : [[x - 1.5, y], [x + 1.5, y]])
  }
  sheet.take(strip(ends[0]!, ends.at(-1)!, 1.6))
  const texts: Vec2[][] = []
  for (let i = 1; i < points.length; i++) {
    const [a, b] = [ends[i - 1]!, ends[i]!]
    const text = exact(points[i]! - points[i - 1]!)
    const m = along(a, b, 0.5)
    const turn = flat ? 0 : -90
    const at = (up: number): Vec2 => (flat ? [m[0], m[1] - up] : [m[0] - up, m[1]])
    // Texts of narrow pieces stand higher, each where the ones before leave room.
    const heights = sheet.textWidth(text, 6) > distance(a, b) - 1.5 ? [3.6, 5.7, 1.5] : [1.5, 3.6, 5.7]
    const up = heights.find((n) => !texts.some((other) => overlap(sheet.textArea(text, at(n), 6, turn), other))) ?? heights[0]!
    texts.push(sheet.textArea(text, at(up), 6, turn))
    sheet.take(texts.at(-1)!)
    sheet.text(text, at(up), 6, { turn })
  }
}

function drawBlock(sheet: Sheet, plan: FloorPlan, storey: { name: string; floor: number | null; living: number | null }, info: PlanInfo, scale: Scale) {
  const [left, right] = [MARGIN, sheet.width - MARGIN]
  const top = sheet.height - MARGIN - BLOCK
  sheet.line([[left, top], [right, top], [right, top + BLOCK], [left, top + BLOCK], [left, top]], 0.35)

  // North arrow
  const middleOf: Vec2 = [left + 14, top + BLOCK / 2]
  const [nx, ny] = [plan.north[0], -plan.north[1]]
  const point = (length: number, across = 0): Vec2 => [middleOf[0] + nx * length - ny * across, middleOf[1] + ny * length + nx * across]
  sheet.area([[point(10), point(-8, 4), point(-5), point(-8, -4)]], '#fff')
  sheet.area([[point(10), point(-8, 4), point(-5)]], INK)
  sheet.text(labels.north, point(13), 8, { bold: true })

  // Scale and scale bar
  const bar = left + 34
  const metre = 1000 / scale
  sheet.text(labels.scale(scale), [bar, top + 7], 14, { align: 'left', bold: true })
  for (let i = 0; i < 5; i++) {
    const [x0, x1] = [bar + i * metre, bar + (i + 1) * metre]
    sheet.area([[[x0, top + 15], [x1, top + 15], [x1, top + 17], [x0, top + 17]]], i % 2 ? '#fff' : INK, 0.13)
  }
  for (let i = 0; i <= 5; i++) sheet.text(i === 5 ? '5 m' : String(i), [bar + i * metre, top + 20], 6)
  sheet.text(labels.print, [bar, top + 26], 6, { align: 'left' })
  sheet.text(labels.doors, [bar, top + 30], 6, { align: 'left' })

  // What it is
  const column = bar + 112
  const width = right - column - 3
  const areaOf = (value: number | null) => (value === null ? texts.outcomes.unklar : `${format(value)} m²`)
  sheet.text(`${info.project}, ${labels.variant} ${info.variant}`, [column, top + 5], 10, { align: 'left', bold: true, max: width })
  sheet.text(`${labels.title} ${storey.name}`, [column, top + 11], 10, { align: 'left', bold: true, max: width })
  const lines = [
    labels.areas(areaOf(storey.floor), areaOf(storey.living)),
    labels.state(info.state),
    labels.date(info.date.toLocaleDateString('de-DE', { day: '2-digit', month: '2-digit', year: 'numeric' })),
  ]
  lines.forEach((line, i) => sheet.text(line, [column, top + 16.5 + i * 4], 7, { align: 'left', max: width }))
  sheet.text(labels.draft, [column, top + 32], 8, { align: 'left', bold: true, max: width })
  if (info.confidential) sheet.text(labels.confidential, [column, top + 28], 7, { align: 'left', bold: true, max: width })
}

/** One page per storey, exactly to scale. Throws a UserError when a storey does not fit on the paper. */
export function floorPlanPdf(house: House, info: PlanInfo, scale: Scale): Promise<Buffer> {
  const pages = house.geschosse.map((storey) => {
    const plan = floorPlan(house, storey)
    const size = pageFor(plan, scale)
    if (!size) throw new UserError(labels.tooLarge(printable(storey.name), scale, scale === 50 && pageFor(plan, 100) !== null))
    return { storey, plan, size }
  })
  const areas = livingAreas(house, 0).storeys
  const doc = new PDFDocument({
    autoFirstPage: false, pdfVersion: '1.7', lang: 'de-DE',
    info: { Title: oneLine(`${labels.title} ${info.project}, ${info.variant}`), CreationDate: info.date, Producer: 'Hausplaner', Creator: 'Hausplaner' },
  })
  // Print dialogs start with "actual size" instead of fitting the page.
  // pdfkit has no option for it, but closes the reference itself.
  ;(doc as unknown as { _root: { data: Record<string, unknown> } })._root.data.ViewerPreferences = doc.ref({ PrintScaling: 'None' })
  doc.registerFont('normal', join(FONTS, 'DejaVuSans.ttf'))
  doc.registerFont('bold', join(FONTS, 'DejaVuSans-Bold.ttf'))
  const result = new Promise<Buffer>((done, failed) => {
    const parts: Buffer[] = []
    doc.on('data', (part: Buffer) => parts.push(part)).on('end', () => done(Buffer.concat(parts))).on('error', failed)
  })
  pages.forEach(({ storey, plan, size: [width, height] }, i) => {
    doc.addPage({ size: [width * MM, height * MM], margin: 0 })
    const sheet = new Sheet(doc, width, height)
    const { box } = plan
    const centre = middle([[box.minX, box.minY], [box.maxX, box.maxY]])
    const field: Vec2 = [width / 2, MARGIN + (height - 2 * MARGIN - BLOCK) / 2]
    // y points up in the house and down on paper.
    const place: Place = ([x, y]) => [field[0] + ((x - centre[0]) * 1000) / scale, field[1] - ((y - centre[1]) * 1000) / scale]

    const content = [...plan.walls, ...plan.lowWalls, ...plan.stairs.map((s) => s.outline), ...plan.openings.map((o) => strip(...o.ends, o.thickness)), ...storey.raeume.map((r) => r.umriss)].flat().map(place)
    const fits = ([x, y]: Vec2) => x >= MARGIN && x <= width - MARGIN && y >= MARGIN && y <= height - MARGIN - BLOCK
    if (!content.every(fits)) throw new UserError(labels.outside(printable(storey.name)))

    sheet.line([...plan.outline, plan.outline[0]!].map(place))
    for (const stair of plan.stairs) drawStair(sheet, place, stair)
    for (const { line } of plan.heights) sheet.line(line.map(place), 0.13, [3, 1])
    sheet.area(plan.lowWalls.map((ring) => ring.map(place)), '#fff')
    sheet.area(plan.walls.map((ring) => ring.map(place)), WALL)
    for (const room of plan.rooms) drawRoom(sheet, place, room, scale)
    for (const dimension of plan.dimensions) drawDimension(sheet, place, plan, dimension)
    drawClearHeights(sheet, place, plan)
    for (const opening of plan.openings) drawOpening(sheet, place, plan.outline, opening, scale)
    drawBlock(sheet, plan, areas[i]!, info, scale)
  })
  doc.end()
  return result
}
