import { describe, expect, it } from 'vitest'
import { measure, MEASURES, type Setback } from './measures.ts'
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
    const notch = build((h, p) => (p.grundstueck.grenze = [[-20, -20], [30, -20], [30, 30], [6, 30], [5, 7], [4, 30], [-20, 30]]))
    expect(value(notch, 'grenzabstand')).toBeCloseTo(0)
  })
})

describe('setback', () => {
  const rule: Setback = {
    faktor: 1, mindestens: 2.5, schmale_wand: { bis: 5, mindestens: 2 }, giebel_anteil: 0.25, ueberstand_bis: 1.5,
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
  it('reports the whole need where a wall lies outside', () => {
    // The gable sides reach across the boundary and need the most.
    expect(reserve(at(0, -21))).toBeCloseTo(-(eaves + rise / 4))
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
