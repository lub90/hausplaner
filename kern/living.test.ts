import { describe, expect, it } from 'vitest'
import { compareAreas, livingAreas } from './living.ts'
import { signedArea } from './plane.ts'
import { testHouse, threeWalls } from './testhouse.ts'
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
/** A flat storey between the two, with its own room; the attic moves up. */
const three = (h: any) => {
  h.geschosse.splice(1, 0, { id: 'og', name: 'Obergeschoss', hoehe_ok: 2.8, deckenstaerke: 0.3, umriss: h.geschosse[0].umriss, raeume: [room('mitte', inner)] })
  h.geschosse[2].hoehe_ok = 4.6
}
const shifted = (h: any) => {
  const move = ([x, y]: number[]) => [x! + 3, y! - 5]
  for (const g of h.geschosse) {
    g.umriss = g.umriss.map(move)
    for (const r of g.raeume) r.umriss = r.umriss.map(move)
    for (const w of g.waende ?? []) [w.von, w.bis] = [move(w.von), move(w.bis)]
  }
}
const noStair = (h: any) => (h.geschosse[0].treppen = [])
const upper = (change: (h: any) => void = () => {}) => areas((h) => { noStair(h); change(h) }).storeys[1]!.rooms[0]!

describe('room', () => {
  it('counts fully under a flat ceiling', () => {
    const { rooms } = areas(noStair).storeys[0]!
    expect(rooms).toMatchObject([{ id: 'unten', name: 'UNTEN', floor: expect.closeTo(69.56, 6), living: expect.closeTo(69.56, 6), reason: null }])
  })
  it('loses exactly what slanted walls take', () => {
    const { rooms } = areas((h) => { noStair(h); h.geschosse[0].waende.push(...threeWalls.walls.toReversed()) }).storeys[0]!
    expect(rooms[0]!.floor).toBeCloseTo(69.56 - signedArea(threeWalls.outline), 5)
  })
  it('counts half where the ceiling is under 2 m, and not at all under 1 m', () => {
    // Clear height is the next floor minus its slab: 3 m - 0.3 m = 2.7 m.
    const low = (level: number) => areas((h) => { noStair(h); h.geschosse[0].oeffnungen = []; h.geschosse[1].hoehe_ok = level }).storeys[0]!.rooms[0]!.living
    expect(low(2.3)).toBeCloseTo(69.56, 6)
    expect(low(2.29)).toBeCloseTo(34.78, 6)
    expect(low(1.3)).toBeCloseTo(34.78, 6)
    expect(low(1.29)).toBe(0)
  })
  it('takes the clear height of its own storey, not the height above the ground floor', () => {
    // 4.6 m - 0.3 m - 2.8 m = 1.5 m.
    const { storeys } = areas((h) => { noStair(h); three(h) })
    expect(storeys.map((s) => s.living)).toEqual([expect.closeTo(69.56, 6), expect.closeTo(34.78, 6), expect.closeTo(56.0987, 3)])
  })
  it('is unclear where the storey above does not cover it', () => {
    const annex = (h: any) => {
      noStair(h)
      h.geschosse[0].umriss = [[0, 0], [16, 0], [16, 5], [10, 5], [10, 8], [0, 8]]
      h.geschosse[0].raeume.push(room('anbau', [[10.3, 0.3], [15.7, 0.3], [15.7, 4.7], [10.3, 4.7]]))
    }
    const all = areas(annex)
    expect(all.storeys[0]!.rooms).toMatchObject([
      { living: expect.closeTo(69.56, 6), reason: null },
      { floor: expect.closeTo(23.76, 6), living: null, reason: expect.stringMatching(/^ANBAU.*Höhe/) },
    ])
    expect(all).toMatchObject({ living: null, floor: expect.closeTo(162.88, 6) })
    expect(areas((h) => { annex(h); h.geschosse[0].raeume[1].wohnflaeche = 'keine' }).storeys[0]).toMatchObject({ living: expect.closeTo(69.56, 6), reasons: [] })
    // A storey set back in the middle of a room.
    expect(areas((h) => { noStair(h); h.geschosse[1].umriss = [[0, 0], [5, 0], [5, 8], [0, 8]]; h.geschosse[1].waende = []; h.geschosse[1].raeume = [] }).storeys[0]!.living).toBeNull()
  })
  it('is cut by a sloping roof at 1 m and 2 m', () => {
    // Height 1 + y · tan 30°: 2 m at y = 1.7321 and y = 6.2679, so 9.4 × 4.5359 m count fully and the rest half.
    expect(upper()).toMatchObject({ floor: expect.closeTo(69.56, 6), living: expect.closeTo(56.0987, 3) })
    // No knee wall: 1 m at y = 1.7321, 2 m at y = 3.4641. Full: 9.4 × 1.0718 = 10.0749. Half: 9.4 × 3.4641 = 32.5626.
    expect(upper((h) => (h.dach.kniestock = 0)).living).toBeCloseTo(10.0749 + 16.2813, 3)
    expect(upper((h) => (h.dach.kniestock = 2)).living).toBeCloseTo(69.56, 6)
  })
  it('counts half or not at all under a roof that stays low', () => {
    // Ridge at 1.5 m + 4 m · tan 5° = 1.85 m, and at 0.35 m.
    expect(upper((h) => Object.assign(h.dach, { neigung: 5, kniestock: 1.5 })).living).toBeCloseTo(34.78, 6)
    expect(upper((h) => Object.assign(h.dach, { neigung: 5, kniestock: 0, form: 'walmdach' })).living).toBe(0)
  })
  it('does not depend on where the house lies', () => {
    expect(upper(shifted).living).toBeCloseTo(56.0987, 3)
    expect(upper((h) => { shifted(h); h.dach.firstrichtung = 'y' }).living).toBeCloseTo(58.9628, 3)
    expect(upper((h) => { shifted(h); h.dach.form = 'walmdach' }).living).toBeCloseTo(49.6031, 3)
  })
  it('copes with a roof that is almost flat', () => {
    for (const form of ['satteldach', 'walmdach']) {
      expect(upper((h) => Object.assign(h.dach, { form, neigung: 1e-9, kniestock: 3 })).living).toBeCloseTo(69.56, 6)
      expect(upper((h) => Object.assign(h.dach, { form, neigung: 1e-9, kniestock: 0.5 })).living).toBe(0)
    }
  })
  it('follows the direction of the ridge, and all four sides of a hip roof', () => {
    // Ridge along y: 2 m at x = 1.7321 and 8.2679, so 6.5359 × 7.4 = 48.3656 count fully.
    expect(upper((h) => (h.dach.firstrichtung = 'y')).living).toBeCloseTo(48.3656 + (69.56 - 48.3656) / 2, 3)
    // Hip: 6.5359 × 4.5359 = 29.6462.
    expect(upper((h) => (h.dach.form = 'walmdach')).living).toBeCloseTo(29.6462 + (69.56 - 29.6462) / 2, 3)
    expect(upper((h) => Object.assign(h.dach, { form: 'flachdach', kniestock: 1.5 })).living).toBeCloseTo(34.78, 6)
    expect(upper((h) => Object.assign(h.dach, { form: 'flachdach', kniestock: 2 })).living).toBeCloseTo(69.56, 6)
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
  it('loses only the part of the stairwell that lies in it', () => {
    // The well reaches 2 m into this room.
    const r = areas((h) => (h.geschosse[1].raeume = [room('a', [[4, 0.3], [9.7, 0.3], [9.7, 7.7], [4, 7.7]])])).storeys[1]!.rooms[0]!
    expect(r.floor).toBeCloseTo(5.7 * 7.4 - 2, 6)
  })
  it('loses the stairwell in every storey a stair passes, and in no other', () => {
    const floors = (nach: string) => areas((h) => { three(h); h.geschosse[0].treppen[0].nach = nach }).storeys.map((s) => s.floor)
    expect(floors('og')).toEqual([expect.closeTo(65.56, 6), expect.closeTo(65.56, 6), expect.closeTo(69.56, 6)])
    expect(floors('dg')).toEqual([expect.closeTo(65.56, 6), expect.closeTo(65.56, 6), expect.closeTo(65.56, 6)])
  })
  it('counts a stair with up to three risers as floor', () => {
    const steps = (steigungen: number) => areas((h) => (h.geschosse[0].treppen[0].steigungen = steigungen)).storeys[0]!.rooms[0]!.floor
    expect(steps(3)).toBeCloseTo(69.56, 6)
    expect(steps(4)).toBeCloseTo(65.56, 6)
    // The opening above is no floor in any case.
    expect(areas((h) => (h.geschosse[0].treppen[0].steigungen = 3)).storeys[1]!.rooms[0]!.floor).toBeCloseTo(65.56, 6)
  })
  it('leaves out a wall that stands in the room, with its door', () => {
    const { storeys } = areas((h) => {
      noStair(h)
      h.geschosse[0].waende.push({ id: 'mitte', von: [5, 0.3], bis: [5, 4.3], staerke: 0.2 })
      h.geschosse[0].oeffnungen.push({ id: 'd', wand: 'mitte', art: 'durchgang', abstand: 1, breite: 1, hoehe: 2 })
    })
    expect(storeys.map((s) => s.floor)).toEqual([expect.closeTo(69.56 - 0.8, 6), expect.closeTo(69.56, 6)])
  })
  it('leaves out the corner of two walls once', () => {
    // An angle: 3 m and 2 m long on the axes, 0.2 m thick, with a filled corner: 3.1 × 0.2 + 1.9 × 0.2.
    const angle = (turned: boolean) => areas((h) => {
      noStair(h)
      const walls = [{ von: [3, 3], bis: [6, 3] }, { von: [3, 3], bis: [3, 5] }].map(({ von, bis }) => (turned ? { von: bis, bis: von } : { von, bis }))
      walls.forEach((w, i) => h.geschosse[0].waende.push({ id: `w${i}`, ...w, staerke: 0.2 }))
    }).storeys[0]!.floor
    expect(angle(false)).toBeCloseTo(69.56 - 1, 6)
    expect(angle(true)).toBeCloseTo(69.56 - 1, 6)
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
  it('does not mind which way round outlines are given', () => {
    const small = (h: any) => {
      terrace()(h)
      h.geschosse[0].raeume = [room('a', [[0.3, 0.3], [5.3, 0.3], [5.3, 7.7], [0.3, 7.7]])]
    }
    const turned = (h: any) => {
      small(h)
      for (const part of [...h.geschosse, ...h.geschosse.flatMap((g: any) => g.raeume), ...h.aussen.terrassen]) part.umriss = part.umriss.toReversed()
    }
    expect(areas(turned)).toEqual(areas(small))
    expect(areas(turned)).toMatchObject({ living: expect.closeTo(97.0987, 3), storeys: [{ notes: [expect.stringMatching(/32,56 m²/)] }, { notes: [] }] })
  })
  it('is unclear for terraces that overlap each other or the house, not for one above another', () => {
    const second = (change: object) => (h: any) => {
      terrace()(h)
      h.aussen.terrassen.push({ id: 'u', name: 'Zweite', umriss: [[6, -4], [8, -4], [8, 0], [6, 0]], hoehe_ok: 0, ...change })
    }
    const over = [[5, -4], [8, -4], [8, 0], [5, 0]]
    expect(areas(second({}))).toMatchObject({ reasons: [], living: expect.closeTo(131.6587, 3) })
    const all = areas(second({ umriss: over }))
    expect(all).toMatchObject({ living: null, floor: expect.closeTo(139.12, 6), reasons: [expect.stringMatching(/Terrasse.*Zweite.*überdecken/)] })
    expect(areas(second({ umriss: over, hoehe_ok: 1.9 })).living).toBeNull()
    expect(areas(second({ umriss: over, hoehe_ok: 2 })).reasons).toEqual([])
    expect(areas(second({ umriss: over, wohnflaeche: false }))).toMatchObject({ reasons: [], living: expect.closeTo(129.6587, 3) })
    expect(areas(terrace({ umriss: [[2, -4], [6, -4], [6, 6], [2, 6]] }))).toMatchObject({ living: null, reasons: [expect.stringMatching(/Terrasse.*im Haus/)] })
    expect(areas(terrace({ umriss: [[2, -4], [6, -4], [6, 6], [2, 6]], hoehe_ok: -1 })).living).toBeNull()
  })
  it('is unclear for a terrace just below a floor, also beside a smaller cellar', () => {
    const beside = (hoehe_ok: number) => areas((h) => {
      terrace({ umriss: [[6, 1], [9, 1], [9, 4], [6, 4]], hoehe_ok })(h)
      h.geschosse[0].deckenstaerke = 0.2
      h.geschosse.unshift({ id: 'kg', name: 'Keller', hoehe_ok: -2.8, deckenstaerke: 0.2, umriss: [[0, 0], [5, 0], [5, 8], [0, 8]] })
    }).reasons.filter((r) => /Terrasse/.test(r))
    for (const level of [0, -0.19, -0.25, -2.1]) expect(beside(level), String(level)).toHaveLength(1)
    // 2.1 m of air below the slab: a covered terrace.
    expect(beside(-2.3)).toEqual([])
  })
  it('counts a terrace on the roof of a lower storey or on a flat roof', () => {
    const setBack = (h: any) => {
      terrace({ umriss: [[10, 0], [14, 0], [14, 4], [10, 4]], hoehe_ok: 2.9 })(h)
      h.geschosse[0].umriss = [[0, 0], [14, 0], [14, 8], [0, 8]]
    }
    expect(areas(setBack)).toMatchObject({ reasons: [], terraces: [{ living: expect.closeTo(4, 6) }], footprint: expect.closeTo(112, 6) })
    const onTop = (form: string) => (h: any) => {
      terrace({ umriss: [[2, 2], [6, 2], [6, 6], [2, 6]], hoehe_ok: 5.9 })(h)
      Object.assign(h.dach, { form, kniestock: 2.6 })
    }
    expect(areas(onTop('flachdach')).reasons).toEqual([])
    expect(areas(onTop('satteldach')).living).toBeNull()
    // Below a flat roof it lies in the storey.
    expect(areas((h) => { onTop('flachdach')(h); h.aussen.terrassen[0].hoehe_ok = 3 }).living).toBeNull()
    // Lower than the whole house: the ground floor counts, also where nothing stands on it.
    expect(areas((h) => { setBack(h); h.aussen.terrassen[0].hoehe_ok = -1 }).living).toBeNull()
  })
  it('unites the outlines of all storeys in the footprint', () => {
    // Ground floor 10 × 8 m; the attic is moved by 2 m along x: 12 × 8 m.
    const moved = areas((h) => {
      noStair(h)
      Object.assign(h.geschosse[1], { umriss: [[2, 0], [12, 0], [12, 8], [2, 8]], waende: [], raeume: [] })
    })
    expect(moved.footprint).toBeCloseTo(96, 6)
  })
  it('is unclear as soon as one part is', () => {
    const all = areas((h) => (h.dach = null))
    expect(all.storeys.map((s) => s.living)).toEqual([expect.closeTo(65.56, 6), null])
    expect(all).toMatchObject({ living: null, floor: expect.closeTo(131.12, 6), reasons: [expect.stringMatching(/^OBEN.*Dach/)] })
  })
  it('is unclear for a storey without rooms', () => {
    const all = areas((h) => (h.geschosse[1].raeume = []))
    expect(all.storeys[1]).toMatchObject({ floor: null, living: null, reasons: [expect.stringMatching(/Dachgeschoss.*keine Räume/)], notes: [] })
    expect(all).toMatchObject({ floor: null, living: null })
  })
  it('is unclear when rooms overlap or reach out of the storey, not when they touch', () => {
    const with2 = (b: number[][]) => areas((h) => (h.geschosse[0].raeume = [room('a', [[0.3, 0.3], [5, 0.3], [5, 7.7], [0.3, 7.7]]), room('b', b)])).storeys[0]!
    expect(with2([[5, 0.3], [9.7, 0.3], [9.7, 7.7], [5, 7.7]])).toMatchObject({ reasons: [], floor: expect.closeTo(65.56, 6) })
    expect(with2([[4.9, 0.3], [9.7, 0.3], [9.7, 7.7], [4.9, 7.7]])).toMatchObject({ floor: null, living: null, reasons: [expect.stringMatching(/überdecken/)] })
    expect(with2([[5, 0.3], [10.2, 0.3], [10.2, 7.7], [5, 7.7]])).toMatchObject({ floor: null, living: null, reasons: [expect.stringMatching(/über den Umriss/)] })
  })
  it('allows slips of 0.05 m², and rooms that meet inside a wall', () => {
    const second = (from: number, to: number) => areas((h) => {
      noStair(h)
      h.geschosse[0].raeume = [room('a', [[0.3, 0.3], [5, 0.3], [5, 7.7], [0.3, 7.7]].toReversed()), room('b', [[from, 0.3], [to, 0.3], [to, 7.7], [from, 7.7]].toReversed())]
    }).storeys[0]!.reasons
    // 7.4 m long: 5 mm are 0.037 m², 10 mm are 0.074 m².
    expect(second(4.995, 9.7)).toEqual([])
    expect(second(4.99, 9.7)).toHaveLength(1)
    expect(second(5, 10.005)).toEqual([])
    expect(second(5, 10.01)).toHaveLength(1)
    const inWall = areas((h) => {
      noStair(h)
      h.geschosse[0].waende.push({ id: 'mitte', von: [5, 0.3], bis: [5, 7.7], staerke: 0.2 })
      h.geschosse[0].raeume = [room('a', [[0.3, 0.3], [5.1, 0.3], [5.1, 7.7], [0.3, 7.7]]), room('b', [[4.9, 0.3], [9.7, 0.3], [9.7, 7.7], [4.9, 7.7]])]
    }).storeys[0]!
    expect(inWall).toMatchObject({ reasons: [], floor: expect.closeTo(69.56 - 1.48, 6) })
  })
  it('notes a part that belongs to no room', () => {
    expect(areas().storeys[0]!.notes).toEqual([])
    const part = areas((h) => { noStair(h); h.geschosse[0].raeume = [room('a', [[0.3, 0.3], [5.3, 0.3], [5.3, 7.7], [0.3, 7.7]])] }).storeys[0]!
    // 4.4 × 7.4 m are left.
    expect(part).toMatchObject({ notes: [expect.stringMatching(/32,56 m²/)], reasons: [] })
    // 6 cm are 0.444 m², 7 cm are 0.518 m².
    const missing = (width: number) => areas((h) => { noStair(h); h.geschosse[0].raeume = [room('a', [[0.3, 0.3], [9.7 - width, 0.3], [9.7 - width, 7.7], [0.3, 7.7]])] }).storeys[0]!.notes
    expect(missing(0.06)).toEqual([])
    expect(missing(0.07)).toHaveLength(1)
  })
})

describe('comparison', () => {
  it('lists areas that differ, from the house down to the room', () => {
    expect(compareAreas(areas(), areas())).toEqual([])
    const changes = compareAreas(areas(noStair), areas((h) => { noStair(h); h.dach.kniestock = 2}))
    expect(changes).toEqual([
      { title: 'Wohnfläche Haus', before: '125,66 m²', after: '139,12 m²' },
      { title: 'Wohnfläche Dachgeschoss', before: '56,10 m²', after: '69,56 m²' },
      { title: 'Wohnfläche OBEN (oben)', before: '56,10 m²', after: '69,56 m²' },
    ])
  })
  it('lists terraces', () => {
    const terraces = (...list: [string, number][]) => areas((h) => {
      noStair(h)
      h.aussen = { terrassen: list.map(([id, depth], i) => ({ id, name: id.toUpperCase(), umriss: [[4 * i, -depth], [4 * i + 4, -depth], [4 * i + 4, 0], [4 * i, 0]], hoehe_ok: 0 })) }
    })
    expect(compareAreas(terraces(['a', 4], ['b', 2]), terraces(['a', 3], ['c', 2])).filter((c) => !/Haus/.test(c.title))).toEqual([
      { title: 'Wohnfläche A (a)', before: '4,00 m²', after: '3,00 m²' },
      { title: 'Fläche A (a)', before: '16,00 m²', after: '12,00 m²' },
      { title: 'Wohnfläche C (c)', before: 'neu', after: '2,00 m²' },
      { title: 'Fläche C (c)', before: 'neu', after: '8,00 m²' },
      { title: 'Wohnfläche B (b)', before: '2,00 m²', after: 'entfällt' },
      { title: 'Fläche B (b)', before: '8,00 m²', after: 'entfällt' },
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

it('counts the clear height inside a dormer', () => {
  const upper = (gauben: object[]) => areas((h) => (h.dach.gauben = gauben)).storeys[1]!.rooms[0]!
  // 2 m under the roof 1.732 m from the eaves; inside the dormer everything from its front's inner side at 0.7 m counts in full.
  const gain = ((Math.sqrt(3) - 0.7) * 3.6) / 2
  const dormer = { id: 'gaube', seite: 'klein', abstand: 3, breite: 4, zurueck: 0.5, hoehe: 2.3, wandstaerke: 0.2 }
  expect(upper([dormer]).living! - upper([]).living!).toBeCloseTo(gain)
  // Lower than 2 m it changes nothing.
  expect(upper([{ ...dormer, hoehe: 1.9 }]).living).toBeCloseTo(upper([]).living!)
})

it.each([[8, 8], [3, 13], [13, 3]])('leaves out both flights and the landing of a stair with %d and %d steps, on both storeys', (first, second) => {
  // Flights of 2 × 1 m each, landing of 1 × 2 m.
  const { storeys } = areas((h) => Object.assign(h.geschosse[0].treppen[0], {
    von: [2, 6], bis: [4, 6], steigungen: first, podeste: [{ umriss: [[4, 4.5], [5, 4.5], [5, 6.5], [4, 6.5]], von: [4, 5], bis: [2, 5], steigungen: second }],
  }))
  expect(storeys.map((s) => s.rooms[0]!.floor)).toEqual([expect.closeTo(69.56 - 6), expect.closeTo(69.56 - 6)])
  expect(storeys[0]!.rooms[0]!.living).toBeCloseTo(69.56 - 6)
})
