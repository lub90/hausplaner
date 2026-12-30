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
