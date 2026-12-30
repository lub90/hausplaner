import { describe, expect, it } from 'vitest'
import { testHouse } from '../kern/testhouse.ts'
import { parseHouse } from '../kern/validate.ts'
import { floorPlanPdf, type PlanInfo, type Scale } from './pdf.ts'
import { readPdf, type ReadPage } from './readpdf.ts'

const info: PlanInfo = { project: 'Musterprojekt', variant: 'a', state: 'Erster, gespeichert', date: new Date(2026, 4, 3, 12), confidential: true }
async function draw(scale: Scale, change: (h: any) => void = () => {}, about: Partial<PlanInfo> = {}) {
  const raw: any = testHouse()
  raw.geschosse[0].raeume = [{ id: 'r', name: 'Küche', umriss: [[0.3, 0.3], [9.7, 0.3], [9.7, 5.3], [0.3, 5.3]] }]
  change(raw)
  const house = parseHouse(JSON.stringify(raw))
  if (!house.ok) throw new Error(house.errors.join())
  return readPdf(await floorPlanPdf(house.value, { ...info, ...about }, scale))
}
const box = (rings: [number, number][][]) => {
  const [xs, ys] = [rings.flat().map((p) => p[0]), rings.flat().map((p) => p[1])]
  return { left: Math.min(...xs), right: Math.max(...xs), top: Math.min(...ys), bottom: Math.max(...ys) }
}
/** The largest filled area: the walls. */
const walls = (page: ReadPage) => {
  const areas = page.paths.filter((p) => p.kind === 'area').map((p) => box(p.rings))
  return areas.sort((a, b) => (b.right - b.left) * (b.bottom - b.top) - (a.right - a.left) * (a.bottom - a.top))[0]!
}
/** On paper a twentieth of a millimetre is thinner than any line. */
const mm = (value: number) => expect.closeTo(value, 1.3)

describe('scale', () => {
  // The house is 10 × 8 m.
  it.each([[100, 100, 80], [50, 200, 160]] as const)('1:%i draws the house %i × %i mm large', async (scale, width, height) => {
    const { pages, printScaling } = await draw(scale)
    expect(pages).toHaveLength(2)
    for (const page of pages) {
      expect([page.width, page.height]).toEqual([mm(420), mm(297)])
      const { left, right, top, bottom } = walls(page)
      expect([right - left, bottom - top]).toEqual([mm(width), mm(height)])
      expect(page.texts).toContain(`Maßstab 1:${scale}`)
    }
    // Viewers would otherwise shrink the page to the printer's margins.
    expect(printScaling).toBe('None')
  })
  it.each([[100, 10], [50, 20]] as const)('1:%i has a scale bar with pieces of %i mm for one metre', async (scale, metre) => {
    const [page] = (await draw(scale)).pages
    const start = page!.places.find((p) => p.text === `Maßstab 1:${scale}`)!
    const pieces = page!.paths.filter((p) => p.kind === 'area').map((p) => box(p.rings)).filter((b) => Math.abs(b.bottom - b.top - 2) < 0.01 && b.left > start.x - 1)
    expect(pieces).toHaveLength(5)
    pieces.forEach((b, i) => expect([b.left, b.right]).toEqual([mm(start.x + i * metre), mm(start.x + (i + 1) * metre)]))
    expect(page!.texts).toEqual(expect.arrayContaining(['0', '1', '2', '3', '4', '5 m']))
  })
  it('puts an opening where it is, seen from the south', async () => {
    const [page] = (await draw(100)).pages
    const house = walls(page!)
    // The door: 4.15 to 5.15 m from the left, both faces of the 0.3 m wall at the bottom.
    const faces = page!.paths.filter((p) => p.kind === 'line' && !p.dashed).map((p) => box(p.rings)).filter((b) => Math.abs(b.left - house.left - 41.5) < 0.01 && Math.abs(b.right - house.left - 51.5) < 0.01)
    expect(faces.map((b) => house.bottom - b.top).sort((a, b) => a - b)).toEqual([mm(0), mm(3)])
  })
  it('turns the page for a high house', async () => {
    const [page] = (await draw(50, (h) => {
      h.geschosse.length = 1
      Object.assign(h.geschosse[0], { umriss: [[0, 0], [8, 0], [8, 14], [0, 14]], waende: [], oeffnungen: [], treppen: [] })
      h.dach = null
    })).pages
    expect([page!.width, page!.height]).toEqual([mm(297), mm(420)])
  })
  it('keeps the title block free', async () => {
    const deep = (width: number, depth: number, scale: Scale = 50) => draw(scale, (h) => {
      h.geschosse.length = 1
      Object.assign(h.geschosse[0], { umriss: [[0, 0], [width, 0], [width, depth], [0, depth]], waende: [], raeume: [], oeffnungen: [], treppen: [] })
      h.dach = null
    })
    // Lying, 297 - 20 - 36 - 44 = 197 mm are left for 9.85 m; upright 320 mm for 16 m.
    for (const [width, depth, across] of [[10, 9.84, 420], [10, 9.86, 297], [10, 15.99, 297]] as const) {
      const [page] = (await deep(width, depth)).pages
      expect(page!.width).toEqual(mm(across))
      const block = page!.height - 46
      const dimensions = page!.places.filter((p) => p.text === '10,00')
      expect(dimensions.length).toBeGreaterThan(0)
      for (const p of dimensions) expect(p.y).toBeLessThan(block)
      expect(page!.paths.filter((p) => box(p.rings).top < block - 0.1).every((p) => box(p.rings).bottom < block)).toBe(true)
    }
    await expect(deep(10, 16.01)).rejects.toThrow(/1:50 nicht auf A3.*1:100/)
    // 1:100 would not help here.
    await expect(deep(60, 8)).rejects.toThrow('Erdgeschoss passt im Maßstab 1:50 nicht auf A3. Ein kleinerer Maßstab ist noch nicht vorgesehen.')
    await expect(deep(60, 8, 100)).rejects.toThrow('Erdgeschoss passt im Maßstab 1:100 nicht auf A3. Ein kleinerer Maßstab ist noch nicht vorgesehen.')
  })
  it('refuses a plan that would leave something out', async () => {
    const stray = (change: (g: any) => void) => draw(100, (h) => change(h.geschosse[0]))
    const wall = (y: number) => (g: any) => g.waende.push({ id: 'fern', von: [0, y], bis: [5, y], staerke: 0.3 })
    await expect(stray(wall(-60))).rejects.toThrow(/Erdgeschoss.*außerhalb/)
    // On the page, but in the title block: 12 m below the house.
    await expect(stray(wall(-12))).rejects.toThrow(/Erdgeschoss.*außerhalb/)
    await expect(stray((g) => (g.raeume[0].umriss = [[0, 0], [90, 0], [90, 5], [0, 5]]))).rejects.toThrow(/außerhalb/)
    await expect(stray((g) => Object.assign(g.treppen[0], { von: [2, 60], bis: [6, 60] }))).rejects.toThrow(/außerhalb/)
    // Nothing but an opening is left of this wall.
    const gap = (g: any) => {
      g.waende.push({ id: 'fern', von: [0, -60], bis: [2, -60], staerke: 0.3 })
      g.oeffnungen.push({ id: 'd', wand: 'fern', art: 'durchgang', abstand: 0, breite: 2, hoehe: 2 })
    }
    await expect(stray(gap)).rejects.toThrow(/außerhalb/)
    // Low walls under the roof count as well.
    await expect(draw(100, (h) => wall(-60)(h.geschosse[1]))).rejects.toThrow(/Dachgeschoss.*außerhalb/)
    await expect(stray(wall(-0.5))).resolves.toBeDefined()
  })
  it('says so instead of drawing smaller when a storey does not fit', async () => {
    const long = (length: number) => (h: any) => {
      h.geschosse[0].umriss = [[0, 0], [length, 0], [length, 8], [0, 8]]
    }
    // 1:50 leaves 400 mm - 2 × 22 mm = 356 mm: 17.8 m.
    await expect(draw(50, long(17.79))).resolves.toBeDefined()
    await expect(draw(50, long(17.81))).rejects.toThrow(/Erdgeschoss passt im Maßstab 1:50 nicht auf A3.*1:100/)
    await expect(draw(100, long(35.61))).rejects.toThrow(/1:100 nicht auf A3/)
  })
  it('keeps everything on the page, also for a house far from its origin', async () => {
    const move = ([x, y]: number[]) => [x! + 500, y! - 300]
    const { pages } = await draw(50, (h) => {
      for (const g of h.geschosse) {
        g.umriss = g.umriss.map(move)
        for (const r of g.raeume ?? []) r.umriss = r.umriss.map(move)
        for (const w of [...g.waende, ...(g.treppen ?? [])]) [w.von, w.bis] = [move(w.von), move(w.bis)]
      }
    })
    for (const page of pages) {
      const all = box(page.paths.flatMap((p) => p.rings))
      expect([all.left, all.right, all.top, all.bottom]).toEqual([mm(10), mm(410), expect.any(Number), mm(287)])
      expect(all.top).toBeGreaterThan(10)
      expect(walls(page).right - walls(page).left).toEqual(mm(200))
    }
  })
})

// At 1:100 a lying page shows the point x, y of the 10 × 8 m house here.
const paper = (x: number, y: number) => [160 + 10 * x, 170.5 - 10 * y] as [number, number]
const near = ([x, y]: readonly number[], [a, b]: readonly number[], within = 0.05) => Math.hypot(x! - a!, y! - b!) < within
const linesOf = (page: ReadPage, dashed = false) => page.paths.filter((p) => p.kind === 'line' && p.dashed === dashed)
const drawn = (page: ReadPage, a: [number, number], b: [number, number], dashed = false) =>
  linesOf(page, dashed).some(({ rings }) => rings.some((ring) => ring.slice(1).some((p, i) => (near(p, a) && near(ring[i]!, b)) || (near(p, b) && near(ring[i]!, a)))))
/** Middle of a level text; its base line is up to a millimetre lower. */
const middleOf = (page: ReadPage, text: string) => page.places.filter((p) => p.text === text).map((p) => [p.x + p.width / 2, p.y] as [number, number])
/** Rooms of a text that turned texts take on paper cannot be told apart here, so only level ones. */
const collisions = (page: ReadPage, wanted: RegExp) => {
  const texts = page.places.filter((p) => wanted.test(p.text))
  return texts.flatMap((a, i) => texts.slice(i + 1).filter((b) => Math.abs(a.y - b.y) < 1.4 && a.x < b.x + b.width && b.x < a.x + a.width).map((b) => [a.text, b.text]))
}

describe('drawing', () => {
  it('puts dimensions on their side, the whole length outside', async () => {
    const [page] = (await draw(100)).pages as [ReadPage]
    // South: the first piece up to the door, 11 mm below the house.
    expect(drawn(page, [160, 181.5], [260, 181.5])).toBe(true)
    expect(drawn(page, [160, 188.5], [260, 188.5])).toBe(true)
    const [first] = middleOf(page, '4,15')
    expect(first).toEqual([expect.closeTo(180.75, 0), expect.closeTo(180.5, 0)])
    for (const x of [0, 4.15, 5.15, 7.15, 8.65, 10]) expect(drawn(page, [160 + 10 * x, 180], [160 + 10 * x, 183])).toBe(true)
    const whole = middleOf(page, '10,00').sort((a, b) => a[1] - b[1])
    expect(whole).toEqual([[expect.closeTo(210, 0), expect.closeTo(78.5, 0)], [expect.closeTo(210, 0), expect.closeTo(187.5, 0)]])
    expect(drawn(page, [149, 90.5], [149, 170.5])).toBe(true)
    expect(drawn(page, [271, 90.5], [271, 170.5])).toBe(true)
  })
  it('keeps the texts of narrow pieces apart', async () => {
    const [page] = (await draw(100, (h) => {
      h.geschosse[0].oeffnungen = [0, 1, 2, 3].map((i) => ({ id: `f${i}`, wand: 'eg-s', art: 'fenster', abstand: 1 + i * 0.5, breite: 0.24, hoehe: 1 }))
    })).pages as [ReadPage]
    expect(page.texts.filter((t) => t === '0,24')).toHaveLength(4)
    expect(collisions(page, /^\d+,\d+$/)).toEqual([])
  })
  it('draws stairs with treads and an arrow to the upper end', async () => {
    const [page] = (await draw(100)).pages as [ReadPage]
    for (let i = 1; i < 16; i++) expect(drawn(page, paper(2 + i * 0.25, 5.5), paper(2 + i * 0.25, 6.5))).toBe(true)
    const tip = paper(6, 6)
    const heads = linesOf(page).filter((p) => p.rings[0]!.length === 3 && near(p.rings[0]![1]!, tip))
    expect(heads).toHaveLength(1)
    expect(box(heads[0]!.rings)).toEqual({ left: mm(tip[0] - 2.5), right: mm(tip[0]), top: mm(tip[1] - 1), bottom: mm(tip[1] + 1) })
  })
  it('shows only the outline of a stair hidden by the next one', async () => {
    const { pages } = await draw(100, (h) => {
      h.geschosse.splice(1, 0, { ...h.geschosse[1], id: 'og', name: 'Obergeschoss', waende: [], hoehe_ok: 2.8, treppen: [{ id: 'oben', von: [6, 6], bis: [2, 6], breite: 1, steigungen: 14, nach: 'dg' }] })
      h.geschosse[2].hoehe_ok = 5.6
      h.geschosse[0].treppen[0].nach = 'og'
    })
    expect(pages.map((p) => p.texts.filter((t) => t.includes('Stg.')))).toEqual([['16 Stg. 17,5 / 25,0 cm'], ['14 Stg. 20,0 / 28,6 cm'], ['14 Stg. 20,0 / 28,6 cm']])
    expect(drawn(pages[1]!, paper(2, 5.5), paper(6, 5.5), true)).toBe(true)
    const heads = linesOf(pages[1]!).filter((p) => p.rings[0]!.length === 3).map((p) => p.rings[0]![1]!)
    expect(heads.filter((p) => near(p, paper(2, 6)))).toHaveLength(1)
    expect(heads.filter((p) => near(p, paper(6, 6)))).toHaveLength(0)
  })
  it('draws openings by their kind and height', async () => {
    const with1 = async (art: string, bruestung: number) => {
      const opening = { id: 'f', wand: 'eg-s', art, abstand: 1.85, breite: 1, hoehe: 0.8 + (bruestung ? 0 : 1.2), bruestung }
      return (await draw(100, (h) => (h.geschosse[0].oeffnungen = [opening]))).pages[0]!
    }
    // From x = 2 to 3 in the south wall, which goes from y = 0 to 0.3.
    const face = (y: number) => [paper(2, y), paper(3, y)] as const
    const drawnAs = (page: ReadPage) => [0, 0.15, 0.3].map((y) => (drawn(page, ...face(y)) ? 'solid' : drawn(page, ...face(y), true) ? 'dashed' : null))
    expect(drawnAs(await with1('fenster', 0))).toEqual(['solid', 'solid', 'solid'])
    expect(drawnAs(await with1('tuer', 0))).toEqual(['solid', null, 'solid'])
    expect(drawnAs(await with1('durchgang', 0))).toEqual(['dashed', null, 'dashed'])
    const high = await with1('fenster', 1.2)
    expect(drawnAs(high)).toEqual(['dashed', null, 'dashed'])
    expect(drawn(high, paper(2, 0), paper(2, 0.3), true)).toBe(true)
  })
  it('writes the size above the sill, and texts of neighbours never over each other', async () => {
    const [page] = (await draw(100)).pages as [ReadPage]
    const [[, size], [, sill]] = [middleOf(page, '1,50 × 2,20')[0]!, middleOf(page, 'BRH 0,00')[0]!]
    expect(sill! - size!).toBeGreaterThan(1.5)
    const f = (id: string, art: string, abstand: number, breite: number, hoehe: number, bruestung = 0) => ({ id, wand: 'eg-s', art, abstand, breite, hoehe, bruestung })
    const [tight] = (await draw(100, (h) => {
      h.geschosse[0].oeffnungen = [
        f('t', 'tuer', 1, 1, 2), f('ober', 'fenster', 1, 1, 0.4, 2.05), f('seite', 'fenster', 2, 0.3, 2.1),
        f('a', 'fenster', 5, 0.6, 1.2, 0.9), f('b', 'fenster', 5.9, 0.6, 1.2, 0.9),
      ]
    })).pages as [ReadPage]
    const sizes = /×.*\d$|^BRH/
    expect(tight.texts.filter((t) => sizes.test(t))).toHaveLength(9)
    // Also on the inner side, where the lines grow upwards.
    const inner = (text: string) => middleOf(tight, text).filter(([, y]) => y < paper(0, 0.3)[1]).map((p) => p[1]).sort((a, b) => a - b)
    expect(inner('0,60 × 1,20').length).toBeGreaterThan(0)
    inner('0,60 × 1,20').forEach((y, i) => expect(inner('BRH 0,90')[i]! - y).toBeCloseTo(2.2, 1))
    // Neither over each other nor over dimensions and rooms.
    expect(collisions(tight, /./)).toEqual([])
    const chain = 181.5
    for (const p of tight.places.filter((t) => sizes.test(t.text))) expect(Math.abs(p.y - chain)).toBeGreaterThan(1.5)
  })
  it.each([
    ['dimensions', 14, 0.3, 0.5, () => {}],
    ['a stair', 12, 0.6, 0.75, (g: any) => Object.assign(g.treppen[0], { von: [2, 1], bis: [6, 1] })],
    ['a room', 12, 0.6, 0.75, (g: any) => (g.raeume[0].umriss = [[0.3, 0.3], [9.7, 0.3], [9.7, 1.5], [0.3, 1.5]])],
  ] as const)('keeps the texts of many windows off those of %s', async (_, count, breite, every, change) => {
    const [page] = (await draw(100, (h) => {
      h.geschosse[0].oeffnungen = Array.from({ length: count }, (_, i) => ({ id: `f${i}`, wand: 'eg-s', art: 'fenster', abstand: 0.35 + i * every, breite, hoehe: 1.2, bruestung: 0.9 }))
      change(h.geschosse[0])
    })).pages as [ReadPage]
    expect(page.texts.filter((t) => t === 'BRH 0,90')).toHaveLength(count)
    expect(collisions(page, /./)).toEqual([])
  })
  it('draws the lines of clear height where they are, each with its own height', async () => {
    const page = (await draw(100, (h) => (h.dach.kniestock = 0))).pages[1]!
    const inset = (height: number) => height / Math.tan(Math.PI / 6)
    for (const y of [inset(1), 8 - inset(1), inset(2), 8 - inset(2)]) expect(drawn(page, paper(0, y), paper(10, y), true)).toBe(true)
    for (const height of [1, 2]) {
      const lines = [inset(height), 8 - inset(height)].map((y) => paper(0, y)[1]).sort((a, b) => a - b)
      const labels = middleOf(page, `lichte Höhe ${height} m`).map((p) => p[1]).sort((a, b) => a - b)
      expect(labels).toHaveLength(2)
      labels.forEach((y, i) => expect(lines[i]! - y).toBeCloseTo(0.7, 0))
    }
  })
  it('moves the text of a clear height out of a wall', async () => {
    const page = (await draw(100, (h) => h.geschosse[1].waende.push({ id: 'innen', von: [1.8, 0.3], bis: [1.8, 7.7], staerke: 0.2 }))).pages[1]!
    const texts = page.places.filter((p) => p.text === 'lichte Höhe 2 m')
    expect(texts).toHaveLength(2)
    for (const { x, width } of texts) expect(x > paper(1.9, 0)[0] || x + width < paper(1.7, 0)[0]).toBe(true)
    // Nor does it stand on the treads of a stair, here right above the line at y = 6.27.
    const above = (await draw(100, (h) => Object.assign(h.geschosse[0].treppen[0], { von: [1, 6.8], bis: [5, 6.8] }))).pages[1]!
    const [upper] = above.places.filter((p) => p.text === 'lichte Höhe 2 m').sort((a, b) => a.y - b.y)
    expect(upper!.x).toBeGreaterThan(paper(5, 0)[0])
  })
  it('names the lines around dormers without texts over each other', async () => {
    const dormer = { seite: 'klein', breite: 2.4, zurueck: 0.5, hoehe: 2.2, wandstaerke: 0.2 }
    const page = (await draw(100, (h) => {
      Object.assign(h.dach, { kniestock: 0, neigung: 40, gauben: [{ ...dormer, id: 'g1', abstand: 1 }, { ...dormer, id: 'g2', abstand: 6 }] })
      h.geschosse[1].raeume = [{ id: 'oben', name: 'Zimmer', umriss: [[0.3, 0.3], [9.7, 0.3], [9.7, 7.7], [0.3, 7.7]] }]
    })).pages[1]!
    expect(collisions(page, /./)).toEqual([])
    for (const height of [1, 2]) expect(page.texts.filter((t) => t === `lichte Höhe ${height} m`).length).toBeGreaterThanOrEqual(2)
  })
  it('names each height once where no place is free', async () => {
    const page = (await draw(100, (h) => {
      h.dach.kniestock = 0
      // 0.7 m between the walls are less than the text needs.
      for (let x = 1; x < 10; x++) h.geschosse[1].waende.push({ id: `w${x}`, von: [x, 0.3], bis: [x, 7.7], staerke: 0.3 })
    })).pages[1]!
    for (const height of [1, 2]) expect(page.texts.filter((t) => t === `lichte Höhe ${height} m`)).toHaveLength(1)
  })
  it('writes no name past the end of a short line', async () => {
    const page = (await draw(100, (h) => {
      const dormer = { seite: 'klein', breite: 1.6, zurueck: 0.5, hoehe: 2.2, wandstaerke: 0.2 }
      Object.assign(h.dach, { kniestock: 0, neigung: 40, gauben: [{ ...dormer, id: 'g1', abstand: 1 }, { ...dormer, id: 'g2', abstand: 6 }] })
    })).pages[1]!
    const lines = linesOf(page, true).flatMap((p) => p.rings).map((ring) => box([ring]))
    const labels = page.places.filter((p) => /^lichte Höhe/.test(p.text))
    // The fronts of the dormers are 12 mm long, the text 14 mm.
    expect(lines.filter((l) => Math.abs(l.right - l.left - 12) < 0.01)).not.toHaveLength(0)
    expect(labels.length).toBeGreaterThanOrEqual(6)
    // Turned texts start at the bottom and run up along the sides.
    const above = (l: (typeof lines)[number], { x, y, width }: (typeof labels)[number]) => l.bottom - l.top < 0.01 && Math.abs(l.top - 0.7 - y) < 0.3 && x > l.left - 0.1 && x + width < l.right + 0.1
    const beside = (l: (typeof lines)[number], { x, y, width }: (typeof labels)[number]) => l.right - l.left < 0.01 && Math.abs(l.left - 0.7 - x) < 0.3 && y < l.bottom + 0.1 && y - width > l.top - 0.1
    for (const label of labels) expect(lines.some((l) => above(l, label) || beside(l, label)), JSON.stringify(label)).toBe(true)
  })
  it('draws a landing and keeps the name of a height off it', async () => {
    const landing = [[0.5, 5.3], [3, 5.3], [3, 7.3], [0.5, 7.3]]
    const [ground, attic] = (await draw(100, (h) => Object.assign(h.geschosse[0].treppen[0], { von: [5, 6.8], bis: [3, 6.8], steigungen: 8, podeste: [{ umriss: landing, von: [3, 5.8], bis: [5, 5.8], steigungen: 8 }] }))).pages as [ReadPage, ReadPage]
    for (const page of [ground, attic]) {
      landing.forEach(([x, y], i) => expect(drawn(page, paper(x!, y!), paper(...(landing[(i + 1) % 4] as [number, number])))).toBe(true))
    }
    const [upper] = attic.places.filter((p) => p.text === 'lichte Höhe 2 m').sort((a, b) => a.y - b.y)
    expect(upper!.x).toBeGreaterThan(paper(5, 0)[0])
  })
  it('leaves walls below the cut white', async () => {
    const page = (await draw(100, (h) => (h.dach.kniestock = 0.5))).pages[1]!
    // 1 m high 0.866 m from the eaves: only the gable walls between are cut.
    const cut = page.paths.filter((p) => p.kind === 'area' && p.fill === '#8a8a8a').map((p) => box(p.rings))
    expect(cut).toEqual([expect.objectContaining({ top: mm(paper(0, 8 - 0.866)[1]), bottom: mm(paper(0, 0.866)[1]) })])
    // The walls along the eaves, on the whole length.
    const white = page.paths.filter((p) => p.kind === 'area' && p.fill === '#ffffff').flatMap((p) => p.rings.map((r) => box([r]))).filter((b) => b.right - b.left > 90)
    const strip = (y0: number, y1: number) => ({ left: mm(160), right: mm(260), top: mm(paper(0, y1)[1]), bottom: mm(paper(0, y0)[1]) })
    expect(white.sort((a, b) => a.top - b.top)).toEqual([strip(8 - 0.866, 8), strip(0, 0.866)])
  })
  it('writes each room into its own outline, smaller where it is tight', async () => {
    const [page] = (await draw(100, (h) => {
      h.geschosse[0].raeume = [
        { id: 'l', name: 'Links', umriss: [[0.3, 0.3], [5, 0.3], [5, 5.3], [0.3, 5.3]] },
        { id: 'r', name: 'Rechts', umriss: [[5.1, 0.3], [9.7, 0.3], [9.7, 5.3], [5.1, 5.3]] },
        { id: 'k', name: 'Kammer', umriss: [[0.3, 6.6], [1.4, 6.6], [1.4, 7.7], [0.3, 7.7]] },
      ]
    })).pages as [ReadPage]
    const inside = (text: string, [x0, y0]: number[], [x1, y1]: number[]) => {
      const [[x, y]] = middleOf(page, text) as [[number, number]]
      const [from, to] = [paper(x0!, y1!), paper(x1!, y0!)]
      return x > from[0] && x < to[0] && y > from[1] && y < to[1]
    }
    expect(['Links', '23,50 m²'].map((t) => inside(t, [0.3, 0.3], [5, 5.3]))).toEqual([true, true])
    expect(['Rechts', '23,00 m²'].map((t) => inside(t, [5.1, 0.3], [9.7, 5.3]))).toEqual([true, true])
    expect(['Kammer', '1,21 m²'].map((t) => inside(t, [0.3, 6.6], [1.4, 7.7]))).toEqual([true, true])
    const width = (text: string) => page.places.find((p) => p.text === text)!.width / text.length
    expect(width('1,21 m²')).toBeLessThan(width('23,50 m²') * 0.8)
  })
})

describe('content', () => {
  it('names project, variant, storey, state, date and what the plan is not', async () => {
    const { pages, info: about } = await draw(100)
    const [ground, attic] = pages.map((p) => p.texts)
    for (const page of [ground, attic]) {
      expect(page).toEqual(expect.arrayContaining([
        'Musterprojekt, Variante a', 'Stand: Erster, gespeichert', 'Erstellt am 03.05.2026', 'Entwurf, kein Plan für die Bauausführung', 'Vertraulich', 'N',
      ]))
    }
    expect(ground).toContain('Grundriss Erdgeschoss')
    expect(attic).toContain('Grundriss Dachgeschoss')
    expect(about.Title).toBe('Grundriss Musterprojekt, a')
    expect((await draw(100, undefined, { confidential: false })).pages[0]!.texts).not.toContain('Vertraulich')
  })
  it('shows rooms, openings, stairs and dimensions', async () => {
    const [{ texts }] = (await draw(100)).pages as [ReadPage]
    // 9.4 × 5 m; the stair starts at y = 5.5.
    expect(texts).toEqual(expect.arrayContaining(['Küche', '47,00 m²', '9,40 × 5,00 m', '1,00 × 2,10', '1,50 × 2,20', 'BRH 0,00', '16 Stg. 18,8 / 25,0 cm']))
    expect(texts).toEqual(expect.arrayContaining(['4,15', '1,00', '2,00', '1,50', '1,35', '10,00', '8,00']))
    expect(texts).toContain('Raumfläche 47,00 m², Wohnfläche 47,00 m² (Terrassen nicht enthalten)')
  })
  it('shows living area only where it differs, and says when it is unclear', async () => {
    const attic = async (change: (h: any) => void) => {
      const { pages } = await draw(100, (h) => {
        h.geschosse[0].treppen = []
        h.geschosse[1].raeume = [{ id: 'o', name: 'Oben', umriss: [[0.3, 0.3], [9.7, 0.3], [9.7, 7.7], [0.3, 7.7]] }]
        change(h)
      })
      return pages[1]!
    }
    const sloping = await attic(() => {})
    expect(sloping.texts).toEqual(expect.arrayContaining(['69,56 m²', 'Wohnfläche 56,10 m²', 'lichte Höhe 2 m']))
    expect(sloping.paths.filter((p) => p.dashed)).toHaveLength(2)
    expect((await attic((h) => (h.dach = null))).texts).toContain('Wohnfläche unklar')
    expect((await attic((h) => (h.dach.kniestock = 2))).texts.filter((t) => /^Wohnfläche/.test(t))).toEqual([])
  })
  it('keeps letters beyond German, cuts endless names and never adds lines', async () => {
    const [{ texts, places }] = (await draw(100, (h) => (h.geschosse[0].raeume[0].name = 'Łóżko ε'), { project: `Haus\nZwei ${'x'.repeat(500)}` }).then((r) => r.pages)) as [ReadPage]
    expect(texts).toContain('Łóżko ε')
    const title = places.find((p) => p.text.startsWith('Haus Zwei xxx'))!
    expect(title.text).toMatch(/…$/)
    // The frame of the title block ends at 410 mm.
    expect(title.x + title.width).toBeLessThan(410)
  })
  it('stays quick with very many openings', async () => {
    const many = Array.from({ length: 2000 }, (_, i) => ({ id: `f${i}`, wand: 'eg-s', art: 'fenster', abstand: i * 0.0045, breite: 0.004, hoehe: 1 }))
    const start = process.threadCpuUsage()
    const [page] = (await draw(100, (h) => (h.geschosse[0].oeffnungen = many))).pages as [ReadPage]
    expect(page.texts.filter((t) => t.endsWith('× 1,00'))).toHaveLength(2000)
    // Searching a free place for each took more than 45 s. Time of this thread alone, so a busy computer does not matter much.
    const { user, system } = process.threadCpuUsage(start)
    expect((user + system) / 1e6).toBeLessThan(40)
  })
  it('stays quick with names of any length', async () => {
    const endless = 'x'.repeat(100_000)
    const [page] = (await draw(100, (h) => {
      h.geschosse[0].name = endless
      h.geschosse[0].raeume[0].name = endless
    }, { project: endless })).pages as [ReadPage]
    expect(page.texts.filter((t) => /^x+…$/.test(t))).not.toHaveLength(0)
    expect(page.texts.some((t) => t.length > 201)).toBe(false)
  })
  it('works without walls, rooms and roof', async () => {
    const { pages } = await draw(100, (h) => {
      h.geschosse.length = 1
      Object.assign(h.geschosse[0], { waende: [], oeffnungen: [], raeume: [], treppen: [] })
      h.dach = null
    })
    expect(pages[0]!.texts).toContain('Raumfläche unklar, Wohnfläche unklar (Terrassen nicht enthalten)')
  })
  it('points north the way the house is turned', async () => {
    const tip = async (drehung: number) => {
      const [page] = (await draw(100, (h) => (h.lage.drehung = drehung))).pages
      const arrow = page!.paths.filter((p) => p.kind === 'area' && p.rings[0]!.length === 3)[0]!.rings[0]!
      const centre = [24, 269]
      return arrow[0]!.map((v, i) => Math.round(v - centre[i]!) + 0)
    }
    expect(await tip(0)).toEqual([0, -10])
    // x points north, so north is on the right of the drawing.
    expect(await tip(90)).toEqual([10, 0])
  })
})
