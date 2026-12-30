import { describe, expect, it } from 'vitest'
import { compareAreas, livingAreas } from './living.ts'
import { testHouse } from './testhouse.ts'
import { parseHouse } from './validate.ts'

const inner = [[0.3, 0.3], [9.7, 0.3], [9.7, 7.7], [0.3, 7.7]]
const room = (id: string, umriss: number[][], change: object = {}) => ({ id, name: id.toUpperCase(), umriss, ...change })
/** One room per storey, 9.4 × 7.4 m = 69.56 m²; the stair covers x 2 to 6, y 5.5 to 6.5. */
function areas(change: (h: any) => void = () => {}, share = 0.25) {
  const raw: any = testHouse()
  raw.geschosse[0].raeume = [room('unten', inner)]
  raw.geschosse[1].raeume = [room('oben', inner)]
  change(raw)
  const house = parseHouse(JSON.stringify(raw))
  if (!house.ok) throw new Error(house.errors.join())
  return livingAreas(house.value, share)
}
const noStair = (h: any) => (h.geschosse[0].treppen = [])
const upper = (change: (h: any) => void = () => {}) => areas((h) => { noStair(h); change(h) }).storeys[1]!.rooms[0]!

describe('room', () => {
  it('counts fully under a flat ceiling', () => {
    const { rooms } = areas(noStair).storeys[0]!
    expect(rooms).toMatchObject([{ id: 'unten', name: 'UNTEN', floor: expect.closeTo(69.56, 6), living: expect.closeTo(69.56, 6), reason: null }])
  })
  it('counts half where the ceiling is under 2 m, and not at all under 1 m', () => {
    // Clear height is the next floor minus its slab: 3 m - 0.3 m = 2.7 m.
    const low = (level: number) => areas((h) => { noStair(h); h.geschosse[0].oeffnungen = []; h.geschosse[1].hoehe_ok = level }).storeys[0]!.rooms[0]!.living
    expect(low(2.3)).toBeCloseTo(69.56, 6)
    expect(low(2.29)).toBeCloseTo(34.78, 6)
    expect(low(1.3)).toBeCloseTo(34.78, 6)
    expect(low(1.29)).toBe(0)
  })
  it('is cut by a sloping roof at 1 m and 2 m', () => {
    // Height 1 + y · tan 30°: 2 m at y = 1.7321 and y = 6.2679, so 9.4 × 4.5359 m count fully and the rest half.
    expect(upper()).toMatchObject({ floor: expect.closeTo(69.56, 6), living: expect.closeTo(56.0987, 3) })
    // No knee wall: 1 m at y = 1.7321, 2 m at y = 3.4641. Full: 9.4 × 1.0718 = 10.0749. Half: 9.4 × 3.4641 = 32.5626.
    expect(upper((h) => (h.dach.kniestock = 0)).living).toBeCloseTo(10.0749 + 16.2813, 3)
    expect(upper((h) => (h.dach.kniestock = 2)).living).toBeCloseTo(69.56, 6)
  })
  it('follows the direction of the ridge, and all four sides of a hip roof', () => {
    // Ridge along y: 2 m at x = 1.7321 and 8.2679, so 6.5359 × 7.4 = 48.3656 count fully.
    expect(upper((h) => (h.dach.firstrichtung = 'y')).living).toBeCloseTo(48.3656 + (69.56 - 48.3656) / 2, 3)
    // Hip: 6.5359 × 4.5359 = 29.6462.
    expect(upper((h) => (h.dach.form = 'walmdach')).living).toBeCloseTo(29.6462 + (69.56 - 29.6462) / 2, 3)
    expect(upper((h) => Object.assign(h.dach, { form: 'flachdach', kniestock: 1.5 })).living).toBeCloseTo(34.78, 6)
  })
  it('cuts rooms of any shape, given either way round', () => {
    // An L: 4 × 7.4 m and 5.4 × 1.2 m along the low side.
    const outline = [[0.3, 0.3], [9.7, 0.3], [9.7, 1.5], [4.3, 1.5], [4.3, 7.7], [0.3, 7.7]]
    const full = 4 * 4.535898
    for (const umriss of [outline, outline.toReversed()]) {
      const r = upper((h) => (h.geschosse[1].raeume = [room('l', umriss)]))
      expect(r.floor).toBeCloseTo(36.08, 6)
      expect(r.living).toBeCloseTo(full + (36.08 - full) / 2, 3)
    }
  })
  it('leaves out the stair below, and the stairwell above', () => {
    const { storeys } = areas()
    expect(storeys[0]!.rooms[0]).toMatchObject({ floor: expect.closeTo(65.56, 6), living: expect.closeTo(65.56, 6) })
    // Of the 4 × 1 m well, 4 × 0.76795 m lie above 2 m, the rest below.
    expect(storeys[1]!.rooms[0]).toMatchObject({ floor: expect.closeTo(65.56, 6), living: expect.closeTo(56.0987 - 3.0718 - 0.4641, 3) })
  })
  it('counts a stair with up to three risers as floor', () => {
    const steps = (steigungen: number) => areas((h) => (h.geschosse[0].treppen[0].steigungen = steigungen)).storeys[0]!.rooms[0]!.floor
    expect(steps(3)).toBeCloseTo(69.56, 6)
    expect(steps(4)).toBeCloseTo(65.56, 6)
  })
  it('leaves out a wall that stands in the room, with its door', () => {
    const r = areas((h) => {
      noStair(h)
      h.geschosse[0].waende.push({ id: 'mitte', von: [5, 0.3], bis: [5, 4.3], staerke: 0.2 })
      h.geschosse[0].oeffnungen.push({ id: 'd', wand: 'mitte', art: 'durchgang', abstand: 1, breite: 1, hoehe: 2 })
    }).storeys[0]!.rooms[0]!
    expect(r.floor).toBeCloseTo(69.56 - 0.8, 6)
  })
  it('counts half or not when marked', () => {
    const marked = (wohnflaeche: string) => upper((h) => (h.geschosse[1].raeume[0].wohnflaeche = wohnflaeche))
    expect(marked('voll').living).toBeCloseTo(56.0987, 3)
    expect(marked('halb')).toMatchObject({ share: 0.5, living: expect.closeTo(28.0494, 3), floor: expect.closeTo(69.56, 6) })
    expect(marked('keine')).toMatchObject({ share: 0, living: 0, floor: expect.closeTo(69.56, 6) })
  })
  it('is unclear in a top storey without a roof, unless it does not count anyway', () => {
    expect(upper((h) => (h.dach = null))).toMatchObject({ living: null, floor: expect.closeTo(69.56, 6), reason: expect.stringMatching(/Dach/) })
    expect(upper((h) => { h.dach = null; h.geschosse[1].raeume[0].wohnflaeche = 'keine' })).toMatchObject({ living: 0, reason: null })
  })
})

describe('storey and house', () => {
  const terrace = (change: object = {}) => (h: any) => {
    noStair(h)
    h.aussen = { terrassen: [{ id: 't', name: 'Terrasse', umriss: [[2, -4], [6, -4], [6, 0], [2, 0]], hoehe_ok: 0, ...change }] }
  }
  it('adds rooms and terraces, and keeps the footprint apart', () => {
    const all = areas(terrace())
    expect(all.storeys.map((s) => [s.name, s.floor, s.living])).toEqual([
      ['Erdgeschoss', expect.closeTo(69.56, 6), expect.closeTo(69.56, 6)], ['Dachgeschoss', expect.closeTo(69.56, 6), expect.closeTo(56.0987, 3)],
    ])
    expect(all.terraces).toMatchObject([{ id: 't', area: expect.closeTo(16, 6), living: expect.closeTo(4, 6) }])
    expect(all).toMatchObject({ floor: expect.closeTo(139.12, 6), living: expect.closeTo(69.56 + 56.0987 + 4, 3), footprint: expect.closeTo(80, 6), reasons: [] })
  })
  it('takes the share of terraces from the project, and leaves out marked ones', () => {
    expect(areas(terrace(), 0.5).terraces[0]!.living).toBeCloseTo(8, 6)
    expect(areas(terrace(), 0).terraces[0]!.living).toBe(0)
    expect(areas(terrace({ wohnflaeche: false })).terraces[0]).toMatchObject({ area: expect.closeTo(16, 6), living: 0 })
  })
  it('is unclear as soon as one part is', () => {
    const all = areas((h) => (h.dach = null))
    expect(all.storeys.map((s) => s.living)).toEqual([expect.closeTo(65.56, 6), null])
    expect(all).toMatchObject({ living: null, floor: expect.closeTo(131.12, 6), reasons: [expect.stringMatching(/^OBEN.*Dach/)] })
  })
  it('is unclear for a storey without rooms', () => {
    const all = areas((h) => (h.geschosse[1].raeume = []))
    expect(all.storeys[1]).toMatchObject({ floor: null, living: null, reasons: [expect.stringMatching(/Dachgeschoss.*keine Räume/)] })
    expect(all).toMatchObject({ floor: null, living: null })
  })
  it('is unclear when rooms overlap or reach out of the storey, not when they touch', () => {
    const with2 = (b: number[][]) => areas((h) => (h.geschosse[0].raeume = [room('a', [[0.3, 0.3], [5, 0.3], [5, 7.7], [0.3, 7.7]]), room('b', b)])).storeys[0]!
    expect(with2([[5, 0.3], [9.7, 0.3], [9.7, 7.7], [5, 7.7]])).toMatchObject({ reasons: [], floor: expect.closeTo(65.56, 6) })
    expect(with2([[4.9, 0.3], [9.7, 0.3], [9.7, 7.7], [4.9, 7.7]])).toMatchObject({ floor: null, living: null, reasons: [expect.stringMatching(/überdecken/)] })
    expect(with2([[5, 0.3], [10.2, 0.3], [10.2, 7.7], [5, 7.7]])).toMatchObject({ floor: null, living: null, reasons: [expect.stringMatching(/über den Umriss/)] })
  })
  it('notes a part that belongs to no room', () => {
    expect(areas().storeys[0]!.notes).toEqual([])
    const part = areas((h) => { noStair(h); h.geschosse[0].raeume = [room('a', [[0.3, 0.3], [5.3, 0.3], [5.3, 7.7], [0.3, 7.7]])] }).storeys[0]!
    // 4.4 × 7.4 m are left.
    expect(part).toMatchObject({ notes: [expect.stringMatching(/32,56 m²/)], reasons: [] })
  })
})

describe('comparison', () => {
  it('lists areas that differ, from the house down to the room', () => {
    expect(compareAreas(areas(), areas())).toEqual([])
    const changes = compareAreas(areas(noStair), areas((h) => { noStair(h); h.dach.kniestock = 2; h.geschosse[0].raeume.push() }))
    expect(changes).toEqual([
      { title: 'Wohnfläche Haus', before: '125,66 m²', after: '139,12 m²' },
      { title: 'Wohnfläche Dachgeschoss', before: '56,10 m²', after: '69,56 m²' },
      { title: 'Wohnfläche OBEN (oben)', before: '56,10 m²', after: '69,56 m²' },
    ])
  })
  it('names floor area, footprint and unclear or missing parts', () => {
    const titles = (list: { title: string; before: string; after: string }[]) => list.map((c) => `${c.title}: ${c.before} → ${c.after}`)
    expect(titles(compareAreas(areas(noStair), areas((h) => { noStair(h); h.dach = null })))).toContain('Wohnfläche Haus: 125,66 m² → unklar')
    const smaller = titles(compareAreas(areas(noStair), areas((h) => {
      noStair(h)
      h.geschosse[1].raeume = [room('neu', [[0.3, 0.3], [5, 0.3], [5, 7.7], [0.3, 7.7]])]
    })))
    expect(smaller).toContain('Raumfläche Haus: 139,12 m² → 104,34 m²')
    expect(smaller).toContain('Raumfläche OBEN (oben): 69,56 m² → entfällt')
    expect(smaller).toContain('Raumfläche NEU (neu): neu → 34,78 m²')
    expect(titles(compareAreas(areas(), areas((h) => h.geschosse.forEach((g: any) => (g.umriss = [[0, 0], [10.5, 0], [10.5, 8], [0, 8]])))))).toContain('Grundfläche des Hauses: 80,00 m² → 84,00 m²')
  })
})
