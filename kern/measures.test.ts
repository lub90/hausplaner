import { describe, expect, it } from 'vitest'
import { measure, MEASURES, outlines, type Setback } from './measures.ts'
import { testHouse, testPlot } from './testhouse.ts'
import { parseHouse, parsePlot } from './validate.ts'
import { createWorld } from './walk.ts'

function build(change: (house: any, plot: any) => void = () => {}) {
  const [rawHouse, rawPlot]: any[] = [testHouse(), testPlot()]
  change(rawHouse, rawPlot)
  const [house, plot] = [parseHouse(JSON.stringify(rawHouse)), parsePlot(JSON.stringify(rawPlot))]
  if (!house.ok || !plot.ok) throw new Error(JSON.stringify([house, plot]))
  return createWorld(plot.value, house.value)
}
const value = (world: ReturnType<typeof build>, name: keyof typeof MEASURES, setback?: Setback) => measure(world, name, setback).value
/** The house is 10 × 8 m, the plot 50 × 50 m at 99.7 m, the floor at 100 m. */
const world = build()
/** Falls from north to south: 99 m at y = -20, 101 m at y = 30. */
const slope = (_: any, p: any) => (p.gelaende_hoehenpunkte = [[-20, -20, 99], [30, -20, 99], [30, 30, 101], [-20, 30, 101]])

describe('site coverage', () => {
  it('counts the house, and separately terraces and outside stairs', () => {
    const w = build((h) => {
      h.aussen = {
        terrassen: [{ id: 't', name: 'T', umriss: [[2, -3], [6, -3], [6, 1], [2, 1]], hoehe_ok: 0 }],
        treppen: [{ id: 's', von: [4, -5], bis: [4, -3], breite: 1, steigungen: 3, hoehe_von: -0.3, hoehe_bis: 0 }],
      }
      h.lage.drehung = 17
    })
    expect(value(w, 'grundflaeche_haus')).toBeCloseTo(80, 4)
    expect(value(w, 'grundflaeche_mit_terrassen')).toBeCloseTo(94, 4)
    expect(value(w, 'grz_haus')).toBeCloseTo(80 / 2500, 6)
    expect(value(w, 'grz_mit_terrassen')).toBeCloseTo(94 / 2500, 6)
  })
  it('does not depend on the direction of the outlines', () => {
    const w = build((h, p) => {
      p.grundstueck.grenze.reverse()
      h.geschosse = h.geschosse.map((g: any) => ({ ...g, umriss: [...g.umriss].reverse() }))
    })
    expect(value(w, 'grz_haus')).toBeCloseTo(80 / 2500, 6)
  })
  it('counts an upper storey that sticks out', () => {
    const w = build((h) => {
      h.geschosse[0].umriss = [[0, 0], [9, 0], [9, 8], [0, 8]]
      h.geschosse[0].oeffnungen = []
    })
    expect(value(w, 'grundflaeche_haus')).toBeCloseTo(80, 4)
  })
})

describe('heights', () => {
  // Skin over the outer wall face: floor 3 + knee wall 1 + 0.3 / cos 30°.
  const eaves = 3 + 1 + 0.3 / Math.cos(Math.PI / 6)
  const ridge = eaves + 4 * Math.tan(Math.PI / 6)
  it('measures eaves and ridge of the roof skin', () => {
    expect(value(world, 'traufhoehe_ueber_eg')).toBeCloseTo(eaves)
    expect(value(world, 'firsthoehe_ueber_eg')).toBeCloseTo(ridge)
    expect(value(world, 'traufhoehe_nn')).toBeCloseTo(100 + eaves)
    expect(value(world, 'firsthoehe_nn')).toBeCloseTo(100 + ridge)
    expect(value(world, 'erdgeschoss_nn')).toBe(100)
  })
  it('measures over the lowest, mean and highest terrain at the corners of the house', () => {
    // The corners lie at y = 0 and y = 8.
    const w = build(slope)
    const [low, high] = [99 + 20 * 0.04, 99 + 28 * 0.04]
    expect(value(w, 'traufhoehe_ueber_gelaende_tief')).toBeCloseTo(100 + eaves - low)
    expect(value(w, 'traufhoehe_ueber_gelaende_mittel')).toBeCloseTo(100 + eaves - (low + high) / 2)
    expect(value(w, 'traufhoehe_ueber_gelaende_hoch')).toBeCloseTo(100 + eaves - high)
    expect(value(w, 'firsthoehe_ueber_gelaende_tief')).toBeCloseTo(100 + ridge - low)
    expect(value(w, 'firsthoehe_ueber_gelaende_mittel')).toBeCloseTo(100 + ridge - (low + high) / 2)
    expect(value(w, 'firsthoehe_ueber_gelaende_hoch')).toBeCloseTo(100 + ridge - high)
  })
  it('takes the terrain under the corners of the moved and turned lowest storey', () => {
    // Turned by 90° the 6 m side of the lowest storey runs along x, its 10 m side from y = 5 to y = 15.
    const w = build((h, p) => {
      slope(h, p)
      h.lage = { bezugspunkt: [12, 5], drehung: 90, ok_eg_nn: 102 }
      h.geschosse[0].umriss = [[0, 0], [10, 0], [10, 6], [0, 6]]
      h.geschosse[1].umriss = [[-3, 0], [10, 0], [10, 8], [-3, 8]]
      h.dach.form = 'flachdach'
    })
    // 99 + 0.04 · 25 = 100.0 m and 99 + 0.04 · 35 = 100.4 m; the skin lies 4.3 m over 102 m.
    expect(value(w, 'traufhoehe_ueber_gelaende_tief')).toBeCloseTo(6.3)
    expect(value(w, 'traufhoehe_ueber_gelaende_mittel')).toBeCloseTo(6.1)
    expect(value(w, 'traufhoehe_ueber_gelaende_hoch')).toBeCloseTo(5.9)
  })
  it('does not count extra points on a straight wall as corners', () => {
    const w = build((h, p) => {
      slope(h, p)
      h.geschosse[0].umriss = [[0, 0], [10, 0], [10, 8], [7, 8], [5, 8], [5, 8], [2, 8], [0, 8]]
    })
    expect(value(w, 'traufhoehe_ueber_gelaende_mittel')).toBeCloseTo(100 + eaves - 99.96)
  })
  it('is unclear where the terrain was not measured', () => {
    const w = build((_, p) => (p.gelaende_hoehenpunkte = [[-20, -20, 99], [30, -20, 99], [30, 5, 101], [-20, 5, 101]]))
    for (const name of ['traufhoehe_ueber_gelaende_tief', 'firsthoehe_ueber_gelaende_mittel', 'firsthoehe_ueber_gelaende_hoch'] as const) {
      expect(measure(w, name)).toEqual({ value: null, reason: expect.stringMatching(/Höhenpunkte/) })
    }
    expect(value(w, 'firsthoehe_nn')).toBeCloseTo(100 + ridge)
  })
  it('knows flat and hip roofs', () => {
    const flat = build((h) => Object.assign(h.dach, { form: 'flachdach', neigung: 20 }))
    expect(value(flat, 'traufhoehe_ueber_eg')).toBeCloseTo(4.3)
    expect(value(flat, 'firsthoehe_ueber_eg')).toBeCloseTo(4.3)
    expect(value(flat, 'dachneigung')).toBe(0)
    const hip = build((h) => (h.dach.form = 'walmdach'))
    expect(value(hip, 'firsthoehe_ueber_eg')).toBeCloseTo(ridge)
    const across = build((h) => (h.dach.firstrichtung = 'y'))
    expect(value(across, 'firsthoehe_ueber_eg')).toBeCloseTo(eaves + 5 * Math.tan(Math.PI / 6))
  })
  it('gives no value without a roof, and says why', () => {
    const w = build((h) => (h.dach = null))
    for (const name of ['traufhoehe_nn', 'firsthoehe_ueber_gelaende_tief', 'dachneigung', 'dachform', 'kniestock', 'dachueberstand', 'dachdeckung'] as const) {
      expect(measure(w, name)).toEqual({ value: null, reason: expect.stringMatching(/kein Dach/) })
    }
  })
})

describe('simple values', () => {
  it('reads roof and size', () => {
    expect(value(world, 'dachneigung')).toBe(30)
    expect(value(world, 'dachform')).toBe('satteldach')
    expect(value(world, 'kniestock')).toBe(1)
    expect(value(world, 'dachueberstand')).toBe(0.5)
    expect(measure(world, 'dachdeckung')).toEqual({ value: null, reason: expect.stringMatching(/Deckung/) })
    expect(value(build((h) => (h.dach.deckung = 'Ziegel')), 'dachdeckung')).toBe('Ziegel')
    expect([value(world, 'hauslaenge'), value(world, 'hausbreite')]).toEqual([10, 8])
    // Over all storeys: 12 m along x, 9 m along y.
    const w = build((h) => {
      h.geschosse[0].umriss = [[0, -1], [10, -1], [10, 8], [0, 8]]
      h.geschosse[1].umriss = [[0, 0], [12, 0], [12, 8], [0, 8]]
      h.lage.drehung = 30
    })
    expect([value(w, 'hauslaenge'), value(w, 'hausbreite')]).toEqual([12, 9])
  })
  it('counts storeys, and full storeys only when all are marked', () => {
    expect(value(world, 'geschosse')).toBe(2)
    expect(measure(world, 'vollgeschosse')).toEqual({ value: null, reason: expect.stringMatching(/Erdgeschoss, Dachgeschoss.*vollgeschoss/) })
    const mark = (eg: boolean, dg?: boolean) => build((h) => {
      h.geschosse[0].vollgeschoss = eg
      if (dg !== undefined) h.geschosse[1].vollgeschoss = dg
    })
    expect(value(mark(true, false), 'vollgeschosse')).toBe(1)
    expect(value(mark(true, true), 'vollgeschosse')).toBe(2)
    expect(measure(mark(true), 'vollgeschosse').reason).toMatch(/^Dachgeschoss/)
  })
})

describe('distance to the boundary', () => {
  const at = (x: number, y: number, drehung = 0) => build((h) => (h.lage = { bezugspunkt: [x, y], drehung, ok_eg_nn: 100 }))
  it('is the shortest from any corner or side', () => {
    expect(value(at(0, 0), 'grenzabstand')).toBeCloseTo(20)
    expect(value(at(17.5, 0), 'grenzabstand')).toBeCloseTo(2.5)
    // Turned by 45° the lowest corner is the reference point itself.
    expect(value(at(0, -15, 45), 'grenzabstand')).toBeCloseTo(5)
  })
  it('sees a boundary corner that points at the middle of a wall', () => {
    const w = build((h, p) => (p.grundstueck.grenze = [[-20, -20], [30, -20], [30, 30], [5, 9], [-20, 30]]))
    expect(value(w, 'grenzabstand')).toBeCloseTo(1)
  })
  it('is negative by how far the house sticks out', () => {
    expect(value(at(22, 0), 'grenzabstand')).toBeCloseTo(-2)
    // Only a side crosses a notch in the boundary, no corner is outside.
    const notch = (...points: number[][]) => build((h, p) => (p.grundstueck.grenze = [[-20, -20], [30, -20], [30, 30], ...points, [-20, 30]]))
    expect(value(notch([6, 30], [5, 7], [4, 30]), 'grenzabstand')).toBeCloseTo(-1)
    expect(value(notch([6, 30], [6, 3], [5, 3], [5, 30]), 'grenzabstand')).toBeCloseTo(-3)
    // The notch runs through the whole house: no corner of either lies inside the other.
    expect(value(notch([6, 30], [6, -5], [5, -5], [5, 30]), 'grenzabstand')).toBeCloseTo(-4)
  })
  it('sees an upper storey that sticks out', () => {
    const w = build((h) => {
      h.lage.bezugspunkt = [17, 0]
      h.geschosse[0].umriss = [[0, 0], [9, 0], [9, 8], [0, 8]]
      h.geschosse[0].oeffnungen = []
    })
    expect(value(w, 'grenzabstand')).toBeCloseTo(3)
  })
})

describe('setback', () => {
  const rule: Setback = {
    faktor: 1, mindestens: 2.5, schmale_wand: { bis: 5, mindestens: 2 }, giebel_anteil: 0.25, ueberstand_bis: 1.5, aussen_bis: 1,
    dach: [{ ueber: 70, anteil: 1 }, { ueber: 45, anteil: 0.25 }],
  }
  const eaves = 0.3 + 4 + 0.3 / Math.cos(Math.PI / 6)
  const rise = 4 * Math.tan(Math.PI / 6)
  const at = (x: number, y: number, change: (h: any, p: any) => void = () => {}) =>
    build((h, p) => {
      h.lage.bezugspunkt = [x, y]
      change(h, p)
    })
  const reserve = (w: ReturnType<typeof build>, r = rule) => value(w, 'abstandsflaeche_reserve', r) as number

  it('is the free depth minus the needed one, at the side with the smallest reserve', () => {
    // 4 m to the south boundary: the eaves side.
    expect(reserve(at(0, -16))).toBeCloseTo(4 - Math.max(2.5, eaves))
    // 4 m to the east boundary: the gable side counts a quarter of the gable.
    expect(reserve(at(16, 0))).toBeCloseTo(4 - (eaves + rise / 4))
  })
  it('never needs less than the minimum, which is smaller for narrow walls', () => {
    const low = { ...rule, faktor: 0.01 }
    expect(reserve(at(0, -16), low)).toBeCloseTo(1.5)
    const narrow = (width: number) => at(0, -16, (h) => {
      h.geschosse = [{ ...h.geschosse[0], umriss: [[0, 0], [width, 0], [width, 30], [0, 30]], waende: [], oeffnungen: [], treppen: [] }]
      Object.assign(h.dach, { geschoss: 'eg', form: 'flachdach', kniestock: 3 })
    })
    expect(reserve(narrow(5), low)).toBeCloseTo(2)
    expect(reserve(narrow(5.01), low)).toBeCloseTo(1.5)
  })
  it('adds steep roofs above their limits only', () => {
    const steep = (neigung: number) => reserve(at(0, -16, (h) => (h.dach.neigung = neigung)))
    const need = (neigung: number, share: number) => {
      const r = (neigung * Math.PI) / 180
      return 4 - (0.3 + 4 + 0.3 / Math.cos(r) + share * 4 * Math.tan(r))
    }
    expect(steep(45)).toBeCloseTo(need(45, 0))
    expect(steep(46)).toBeCloseTo(need(46, 0.25))
    expect(steep(70)).toBeCloseTo(need(70, 0.25))
    expect(steep(71)).toBeCloseTo(need(71, 1))
  })
  it('takes the mean terrain at both ends of the wall', () => {
    // The east wall runs from y = 0 (99.8 m) to y = 8 (100.12 m).
    const h = 100 + 4 + 0.3 / Math.cos(Math.PI / 6) - (99.8 + 100.12) / 2
    expect(reserve(at(16, 0, slope))).toBeCloseTo(4 - (h + rise / 4))
  })
  it('measures along the whole wall, straight ahead', () => {
    // The boundary runs aslant: 6 m in front of one end, 4 m in front of the other.
    const w = at(0, -14, (_, p) => (p.grundstueck.grenze = [[-20, -24], [30, -14], [30, 30], [-20, 30]]))
    const y = (x: number) => -24 + (x + 20) / 5
    expect(reserve(w)).toBeCloseTo(-14 - y(10) - Math.max(2.5, eaves))
    // A boundary corner beside the wall does not lie in front of it.
    const beside = at(0, -14, (_, p) => (p.grundstueck.grenze = [[-20, -20], [-0.5, -20], [-0.5, -14.2], [-0.4, -14.2], [-0.4, -20], [30, -20], [30, 30], [-20, 30]]))
    expect(reserve(beside)).toBeCloseTo(6 - eaves)
  })
  it('counts each storey, also one that sticks out below', () => {
    const w = at(0, -14, (h) => {
      h.geschosse[0].umriss = [[0, -2], [10, -2], [10, 8], [0, 8]]
    })
    // 4 m in front of the lower storey, which ends at the floor above.
    expect(reserve(w)).toBeCloseTo(Math.min(4 - Math.max(2.5, 3.3), 6 - eaves))
  })
  it('measures to another line when the rule names one', () => {
    const line: [number, number][] = [[-20, -30], [30, -30], [30, 30], [-20, 30]]
    expect(measure(at(0, -16), 'abstandsflaeche_reserve', rule, line).value).toBeCloseTo(14 - Math.max(2.5, eaves))
  })
  it('gives a worked example', () => {
    // Flat roof: skin 3 + 1 + 0.3 = 4.3 m over 100 m, terrain 99.7 m, so walls of 4.6 m. 0.5 · 4.6 = 2.3 m, but at least 2.5 m; 6 m are free.
    const w = at(0, -14, (h) => (h.dach.form = 'flachdach'))
    expect(reserve(w, { ...rule, faktor: 0.5 })).toBeCloseTo(3.5)
    // 1 · 4.6 = 4.6 m.
    expect(reserve(w)).toBeCloseTo(1.4)
  })
  it('finds the gables by the direction of the ridge, and none on a hip roof', () => {
    const across = Math.tan(Math.PI / 6) * 5
    // Ridge along y: the south side is the gable.
    expect(reserve(at(0, -16, (h) => (h.dach.firstrichtung = 'y')))).toBeCloseTo(4 - (eaves + across / 4))
    expect(reserve(at(16, 0, (h) => (h.dach.firstrichtung = 'y')))).toBeCloseTo(4 - eaves)
    expect(reserve(at(16, 0, (h) => (h.dach.form = 'walmdach')))).toBeCloseTo(4 - eaves)
    const steep = 0.3 + 4 + 0.3 / Math.cos(Math.PI / 3) + (4 * Math.tan(Math.PI / 3)) / 4
    expect(reserve(at(16, 0, (h) => Object.assign(h.dach, { form: 'walmdach', neigung: 60 })))).toBeCloseTo(4 - steep)
  })
  it('does not depend on the direction of the outlines', () => {
    const turned = at(0, -16, (h, p) => {
      p.grundstueck.grenze.reverse()
      h.geschosse = h.geschosse.map((g: any) => ({ ...g, umriss: [...g.umriss].reverse() }))
    })
    expect(reserve(turned)).toBeCloseTo(4 - eaves)
  })
  it('takes a straight wall as one, also with extra points on it', () => {
    const w = at(0, -16, (h) => (h.geschosse[0].umriss = [[0, 0], [5, 0], [5, 0], [10, 0], [10, 8], [0, 8]]))
    expect(reserve(w, { ...rule, faktor: 0.01 })).toBeCloseTo(1.5)
  })
  it('leaves no free depth where the boundary cuts into the house', () => {
    const w = at(0, 0, (_, p) => (p.grundstueck.grenze = [[-20, -20], [4, -20], [4, 5], [6, 5], [6, -20], [30, -20], [30, 30], [-20, 30]]))
    // Nothing is free in front of any wall that is cut; the south wall alone would have 20 m.
    expect(reserve(w)).toBeCloseTo(-eaves)
    // The same notch with points of the boundary exactly on the wall.
    const touching = at(0, 0, (_, p) => (p.grundstueck.grenze = [[-20, -20], [4, -20], [4, 0], [4, 5], [6, 5], [6, 0], [6, -20], [30, -20], [30, 30], [-20, 30]]))
    expect(reserve(touching)).toBeCloseTo(-eaves)
  })
  it('does not mind a wall that only touches the boundary with its end', () => {
    // The gable sides stand at a right angle on the boundary, 20 m free in front of them.
    const w = at(0, -20)
    expect(reserve(w)).toBeCloseTo(-eaves)
    expect(measure(at(0, 0, (_, p) => (p.grundstueck.grenze = [[-20, -20], [30, -20], [30, 8], [-20, 8]])), 'abstandsflaeche_reserve', rule).value).toBeCloseTo(-eaves)
  })
  it('ignores walls that lie wholly below the ground', () => {
    const w = at(0, -18, (h) => {
      const cellar = { ...h.geschosse[0], id: 'kg', name: 'Keller', hoehe_ok: -3, umriss: [[0, -1.5], [10, -1.5], [10, 8], [0, 8]], waende: [], oeffnungen: [], treppen: [] }
      h.geschosse[0].umriss = [[0, 4], [10, 4], [10, 8], [0, 8]]
      h.geschosse[0].oeffnungen = []
      h.geschosse[1].umriss = [[0, 4], [10, 4], [10, 8], [0, 8]]
      h.geschosse[0].treppen = []
      h.lage.ok_eg_nn = 99.6
      h.geschosse.unshift(cellar)
    })
    // 6 m in front of the storeys above; the cellar alone would leave 0.5 m.
    expect(reserve(w, { ...rule, faktor: 0.01 })).toBeCloseTo(3.5)
  })
  it('counts a cellar wall of which one end shows above the ground', () => {
    // Falls from west (101 m) to east (99 m): the floor above the cellar lies at 100 m.
    const w = at(0, -18, (h, p) => {
      p.gelaende_hoehenpunkte = [[-20, -20, 105], [30, -20, 95], [30, 30, 95], [-20, 30, 105]]
      const cellar = { ...h.geschosse[0], id: 'kg', name: 'Keller', hoehe_ok: -3, umriss: [[0, -1.5], [10, -1.5], [10, 8], [0, 8]], waende: [], oeffnungen: [], treppen: [] }
      for (const g of h.geschosse) Object.assign(g, { umriss: [[0, 4], [10, 4], [10, 8], [0, 8]], oeffnungen: [], treppen: [] })
      h.geschosse.unshift(cellar)
    })
    // 0.5 m free, 2.5 m needed.
    expect(reserve(w, { ...rule, faktor: 0.01 })).toBeCloseTo(-2)
  })
  it('is unclear when the whole house lies below the ground', () => {
    expect(measure(at(0, 0, (h) => (h.lage.ok_eg_nn = 10)), 'abstandsflaeche_reserve', rule)).toEqual({ value: null, reason: expect.stringMatching(/unter dem Gelände/) })
  })
  it('finds the closest of several high parts, also when only one corner is high', () => {
    const outside = (h_: (h: any) => void, plot: (h: any, p: any) => void = () => {}) => measure(at(0, -14, (h, p) => { h_(h); plot(h, p) }), 'abstandsflaeche_reserve', rule).outside
    const box = (id: string, y: number, hoehe_ok = 1) => ({ id, name: id, umriss: [[0, y], [10, y], [10, 0], [0, 0]], hoehe_ok })
    expect(outside((h) => (h.aussen = { terrassen: [box('fern', -2), box('nah', -5), box('mitte', -3)] }))).toMatchObject({ name: 'nah', value: expect.closeTo(-1.5) })
    // The ground falls along y: 99.04 m under the outer corners, 99.24 m under the inner ones. Only the outer ones are over 1 m.
    expect(outside((h) => (h.aussen = { terrassen: [box('t', -5, 0.15)] }), slope)).toMatchObject({ name: 't' })
    // A stair that is entered at its upper end.
    expect(outside((h) => (h.aussen = { treppen: [{ id: 'tr', von: [5, -5], bis: [5, -1], breite: 1, steigungen: 9, hoehe_von: 1.3, hoehe_bis: -0.3 }] }))).toMatchObject({ name: 'tr' })
  })
  it('also gives the reserve of high terraces and outside stairs', () => {
    const outside = (aussen: object, r = rule) => measure(at(0, -14, (h) => (h.aussen = aussen)), 'abstandsflaeche_reserve', r)
    const terrace = (hoehe_ok: number) => ({ terrassen: [{ id: 't', name: 'Terrasse', umriss: [[0, -4], [10, -4], [10, 0], [0, 0]], hoehe_ok }] })
    // 2 m to the boundary, 2.5 m needed. The ground lies 0.3 m below the floor.
    expect(outside(terrace(1)).outside).toMatchObject({ name: 'Terrasse', value: expect.closeTo(-0.5) })
    expect(outside(terrace(0.71)).outside).toBeDefined()
    expect(outside(terrace(0.7)).outside).toBeUndefined()
    const stair = { treppen: [{ id: 'tr', von: [5, -5], bis: [5, -1], breite: 1, steigungen: 9, hoehe_von: -0.3, hoehe_bis: 1.3 }] }
    // The 1 m wide lower end lies 1 m from the boundary and needs 2 m.
    expect(outside(stair).outside).toMatchObject({ name: 'tr', value: expect.closeTo(-1) })
  })
  it('is unclear where the terrain was not measured', () => {
    const w = at(0, 0, (_, p) => (p.gelaende_hoehenpunkte = [[-20, -20, 99], [30, -20, 99], [30, 5, 101], [-20, 5, 101]]))
    expect(measure(w, 'abstandsflaeche_reserve', rule)).toEqual({ value: null, reason: expect.stringMatching(/Höhenpunkte/) })
    // Measured up to y = 9 only: the house ends at 8.
    const short = (change: (h: any) => void) => measure(at(0, 0, (h, p) => {
      p.gelaende_hoehenpunkte = [[-20, -20, 99.7], [30, -20, 99.7], [30, 9, 99.7], [-20, 9, 99.7]]
      change(h)
    }), 'abstandsflaeche_reserve', rule)
    expect(short(() => {}).value).not.toBeNull()
    const unclear = { value: null, reason: expect.stringMatching(/Höhenpunkte/) }
    expect(short((h) => (h.geschosse[1].umriss = [[0, 0], [10, 0], [10, 10], [0, 10]]))).toEqual(unclear)
    for (const hoehe_ok of [0, 3]) expect(short((h) => (h.aussen = { terrassen: [{ id: 't', name: 'T', umriss: [[0, 8], [4, 8], [4, 12], [0, 12]], hoehe_ok }] }))).toEqual(unclear)
  })
  it('reports the whole need where a wall lies outside', () => {
    // The gable sides reach across the boundary and need the most.
    const far = (_: any, p: any) => (p.gelaende_hoehenpunkte = [[-50, -50, 99.7], [50, -50, 99.7], [50, 50, 99.7], [-50, 50, 99.7]])
    expect(reserve(at(0, -21, far))).toBeCloseTo(-(eaves + rise / 4))
  })
  it('is unclear without a roof, and with a wide overhang', () => {
    expect(measure(at(0, 0, (h) => (h.dach = null)), 'abstandsflaeche_reserve', rule)).toMatchObject({ value: null, reason: /./ })
    expect(measure(at(0, 0, (h) => (h.dach.ueberstand = 1.6)), 'abstandsflaeche_reserve', rule).reason).toMatch(/1,50 m/)
    expect(reserve(at(0, 0, (h) => (h.dach.ueberstand = 1.5)))).toBeGreaterThan(0)
  })
  it('does not change when plot and house are turned together', () => {
    for (const degrees of [30, 90, 200]) {
      const turn = ([x, y, z]: number[]) => {
        const [c, s] = [Math.cos((degrees * Math.PI) / 180), Math.sin((degrees * Math.PI) / 180)]
        return [x! * c - y! * s, x! * s + y! * c, ...(z === undefined ? [] : [z])]
      }
      const w = at(16, 0, (h, p) => {
        slope(h, p)
        h.lage.bezugspunkt = turn([16, 0])
        h.lage.drehung = degrees
        p.grundstueck.grenze = p.grundstueck.grenze.map(turn)
        p.gelaende_hoehenpunkte = p.gelaende_hoehenpunkte.map(turn)
        p.nachbargebaeude = []
      })
      expect(reserve(w)).toBeCloseTo(reserve(at(16, 0, slope)))
      expect(value(w, 'grenzabstand')).toBeCloseTo(4)
    }
  })
})

it('has a German label for every value', () => {
  for (const [name, { label }] of Object.entries(MEASURES)) expect(label, name).toMatch(/^[A-ZÄÖÜ]/)
})

describe('outbuildings, dormers and overhangs', () => {
  const garage = { id: 'garage', name: 'Garage', umriss: [[12, 0], [15, 0], [15, 6], [12, 6]], hoehe_ok: 0, hoehe: 2.5 }
  const rule: Setback = { faktor: 0.5, mindestens: 2.5, giebel_anteil: 0, ueberstand_bis: 1.5, aussen_bis: 1, dach: [] }
  const setback = (w: ReturnType<typeof build>) => measure(w, 'abstandsflaeche_reserve', rule)
  it('counts outbuildings with the terraces, not with the house', () => {
    const w = build((h) => (h.aussen = { nebengebaeude: [garage] }))
    expect(value(w, 'grundflaeche_haus')).toBeCloseTo(80)
    expect(value(w, 'grundflaeche_mit_terrassen')).toBeCloseTo(98)
    expect(value(w, 'grz_mit_terrassen')).toBeCloseTo(98 / 2500)
    expect(value(w, 'grz_haus')).toBeCloseTo(80 / 2500)
  })
  it('leaves an outbuilding out of the distance to the boundary', () => {
    // 1 m beside the garage, 6 m beside the house.
    const w = build((h, p) => {
      h.aussen = { nebengebaeude: [garage] }
      p.grundstueck.grenze = [[-20, -20], [16, -20], [16, 30], [-20, 30]]
    })
    expect(value(w, 'grenzabstand')).toBeCloseTo(6)
  })
  it('takes the largest overhang, and each gable its own in the outline of the roof', () => {
    const w = build((h) => (h.dach.ueberstand_giebel = [0.7, 0]))
    expect(value(w, 'dachueberstand')).toBeCloseTo(0.7)
    const [outline] = outlines(w.house!, 'dach')!
    expect(outline).toEqual([[-0.7, -0.5], [10, -0.5], [10, 8.5], [-0.7, 8.5]].map((p) => p.map((v) => expect.closeTo(v))))
  })
  it('names an outbuilding that stands too close by itself', () => {
    // The boundary runs 1 m beside the garage, 6 m beside the house.
    const near = (h: any, p: any) => {
      h.aussen = { nebengebaeude: [garage] }
      p.grundstueck.grenze = [[-20, -20], [16, -20], [16, 30], [-20, 30]]
    }
    // Top at 2.7 m, ground at -0.3 m: 0.5 × 3 m is less than the least depth.
    expect(setback(build(near)).outside).toEqual({ name: 'Garage', value: expect.closeTo(1 - 2.5) })
  })
  it('measures a dormer like a wall from the ground up', () => {
    const raised = (zurueck: number) => setback(build((h, p) => {
      h.dach.gauben = [{ id: 'gaube', seite: 'klein', abstand: 3, breite: 4, zurueck, hoehe: 2.3, wandstaerke: 0.2 }]
      p.grundstueck.grenze = [[-20, -3], [30, -3], [30, 30], [-20, 30]]
    })).outside!
    // Its roof ends 3 + 2.3 + 0.3 m above the floor, that is 5.9 m above the ground.
    expect(raised(0)).toEqual({ name: 'gaube', value: expect.closeTo(3 - 0.5 * 5.9) })
    expect(raised(0.5)).toEqual({ name: 'gaube', value: expect.closeTo(3.5 - 0.5 * 5.9) })
  })
  it('knows eaves and gables of a roof whose ridge runs along y', () => {
    const w = build((h) => Object.assign(h.dach, { firstrichtung: 'y', ueberstand_giebel: [0.7, 0] }))
    expect(outlines(w.house!, 'dach')![0]).toEqual([[-0.5, -0.7], [10.5, -0.7], [10.5, 8], [-0.5, 8]].map((p) => p.map((v) => expect.closeTo(v))))
  })
  it('is unclear when a gable reaches out further than the rule allows', () => {
    const reaching = (gable: number) => setback(build((h) => (h.dach.ueberstand_giebel = [0, gable])))
    expect(reaching(1.6)).toMatchObject({ value: null, reason: expect.stringMatching(/Dachüberstand.*1,50 m/) })
    expect(reaching(1.5).value).not.toBeNull()
  })
  it('measures an outbuilding up to the top of its roof', () => {
    const high = build((h, p) => {
      h.aussen = { nebengebaeude: [{ ...garage, hoehe: 6, dachstaerke: 0.4 }] }
      p.grundstueck.grenze = [[-20, -20], [20, -20], [20, 30], [-20, 30]]
    })
    // 6.4 m above the floor are 6.7 m above the ground; 5 m are free.
    expect(setback(high).outside).toEqual({ name: 'Garage', value: expect.closeTo(5 - 0.5 * 6.7) })
  })
  it('does not take the back of a dormer, which lies in the roof, for a wall', () => {
    const w = build((h, p) => {
      h.dach.gauben = [{ id: 'gaube', seite: 'klein', abstand: 3, breite: 4, zurueck: 0.5, hoehe: 2.3, wandstaerke: 0.2 }]
      p.grundstueck.grenze = [[-20, -20], [30, -20], [30, 10], [-20, 10]]
    })
    // The boundary is closest behind the house, but the front with its 20.5 m decides.
    expect(setback(w).outside).toEqual({ name: 'gaube', value: expect.closeTo(20.5 - 0.5 * 5.9) })
  })
})
