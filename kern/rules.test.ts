import { describe, expect, it } from 'vitest'
import type { Point } from './notes.ts'
import { houseToWorld } from './house.ts'
import type { Vec2 } from './plane.ts'
import { checkRules, checkState, compareResults, parseRules, parseRuleSet, reference, references, type LoadedRule } from './rules.ts'
import { testHouse, testPlot } from './testhouse.ts'
import { parseHouse, parsePlot } from './validate.ts'
import { createWorld } from './walk.ts'

function build(change: (house: any) => void = () => {}) {
  const raw: any = testHouse()
  raw.lage.bezugspunkt = [2, 3]
  raw.dach.deckung = 'Ziegel, rot'
  change(raw)
  const [house, plot] = [parseHouse(JSON.stringify(raw)), parsePlot(JSON.stringify(testPlot()))]
  if (!house.ok || !plot.ok) throw new Error('invalid test data')
  return createWorld(plot.value, house.value)
}
const base = { id: 'r1', titel: 'Regel', quelle: 'Plan Nr. 1', status: 'abgelesen' }
const parse = (...rules: object[]) => parseRules(JSON.stringify({ format: 1, regeln: rules }))
function rule(change: object, geometries: Record<string, Vec2[] | null> = {}): LoadedRule {
  const result = parse({ ...base, ...change })
  if (!result.ok) throw new Error(result.errors.join())
  return { ...result.value[0]!, file: 'regeln/a.json', geometries }
}
const point = (id: string, status: Point['status'], regeln: string[] = []): Point => ({
  id, titel: 'T', status, mit: ['x'], prioritaet: 'hoch', regeln, varianten: [], ort: null, angelegt: '2026-01-01', text: '',
})
const check = (change: object, points: Point[] = [], geometries?: Record<string, Vec2[] | null>, world = build()) =>
  checkRules(world, [rule(change, geometries)], points)[0]!

describe('rules about a value', () => {
  it.each([
    [{ typ: 'max', wert: 'dachneigung', grenze: 30 }, 'eingehalten', 0],
    [{ typ: 'max', wert: 'dachneigung', grenze: 28 }, 'verletzt', 2],
    [{ typ: 'min', wert: 'dachneigung', grenze: 30 }, 'eingehalten', 0],
    [{ typ: 'min', wert: 'dachneigung', grenze: 35 }, 'verletzt', 5],
    [{ typ: 'genau', wert: 'dachneigung', ziel: 30 }, 'eingehalten', 0],
    [{ typ: 'genau', wert: 'dachneigung', ziel: 33 }, 'verletzt', 3],
    [{ typ: 'genau', wert: 'dachneigung', ziel: 33, toleranz: 3 }, 'eingehalten', 0],
    [{ typ: 'genau', wert: 'dachneigung', ziel: 25, toleranz: 3 }, 'verletzt', 2],
    [{ typ: 'bereich', wert: 'dachneigung', von: 30, bis: 45 }, 'eingehalten', 0],
    [{ typ: 'bereich', wert: 'dachneigung', von: 15, bis: 30 }, 'eingehalten', 0],
    [{ typ: 'bereich', wert: 'dachneigung', von: 32, bis: 45 }, 'verletzt', 2],
    [{ typ: 'bereich', wert: 'dachneigung', von: 10, bis: 29 }, 'verletzt', 1],
    [{ typ: 'auswahl', wert: 'dachform', erlaubt: ['walmdach', 'satteldach'] }, 'eingehalten', null],
    [{ typ: 'auswahl', wert: 'dachform', erlaubt: ['flachdach'] }, 'verletzt', null],
    [{ typ: 'auswahl', wert: 'geschosse', erlaubt: [1, 2] }, 'eingehalten', null],
    [{ typ: 'auswahl', wert: 'geschosse', erlaubt: [1, 3] }, 'verletzt', null],
    [{ typ: 'auswahl', wert: 'dachdeckung', erlaubt: ['ziegel, ROT'] }, 'eingehalten', null],
  ])('%j is %s', (change, outcome, deviation) => {
    expect(check(change)).toMatchObject({ id: 'r1', outcome, deviation, source: 'Plan Nr. 1', reasons: [] })
  })
  it('forgives rounding, but not a tenth of a millimetre', () => {
    const w = (x: number) => build((h) => (h.dach.kniestock = x))
    expect(check({ typ: 'max', wert: 'kniestock', grenze: 0.3 }, [], {}, w(0.1 + 0.2)).outcome).toBe('eingehalten')
    expect(check({ typ: 'max', wert: 'kniestock', grenze: 0.3 }, [], {}, w(0.3001)).outcome).toBe('verletzt')
  })
  it('shows value, limit and deviation as text', () => {
    expect(check({ typ: 'max', wert: 'firsthoehe_nn', grenze: 106 })).toMatchObject({
      measured: 'Firsthöhe über NN', valueText: '106,656 m', requiredText: 'höchstens 106,00 m', deviationText: '0,656 m',
    })
    expect(check({ typ: 'max', wert: 'kniestock', grenze: 1 }, [], {}, build((h) => (h.dach.kniestock = 1.0001))).deviationText).toBe('weniger als 0,001 m')
    expect(check({ typ: 'bereich', wert: 'dachneigung', von: 10, bis: 20 })).toMatchObject({ valueText: '30°', requiredText: '10° bis 20°', deviationText: '10°' })
    expect(check({ typ: 'auswahl', wert: 'dachform', erlaubt: ['walmdach', 'flachdach'] })).toMatchObject({ valueText: 'Satteldach', requiredText: 'Walmdach oder Flachdach', deviationText: null })
    expect(check({ typ: 'genau', wert: 'dachneigung', ziel: 25, toleranz: 1 }).requiredText).toBe('genau 25° (± 1°)')
    expect(check({ typ: 'max', wert: 'geschosse', grenze: 1 })).toMatchObject({ valueText: '2', deviationText: '1' })
  })
  it('gives a warning for a rule that should be kept', () => {
    expect(check({ typ: 'max', wert: 'dachneigung', grenze: 20, soll: true })).toMatchObject({ outcome: 'warnung', deviation: 10 })
    expect(check({ typ: 'max', wert: 'dachneigung', grenze: 30, soll: true }).outcome).toBe('eingehalten')
  })
  it('is unclear without a value, and says why', () => {
    const result = check({ typ: 'max', wert: 'vollgeschosse', grenze: 2 })
    expect(result).toMatchObject({ outcome: 'unklar', value: null, valueText: null, deviation: null })
    expect(result.reasons).toEqual([expect.stringMatching(/vollgeschoss/)])
  })
  it('is unclear without a house', () => {
    const world = { ...build(), house: null }
    for (const change of [{ typ: 'max', wert: 'grz_haus', grenze: 1 }, { typ: 'innerhalb_flaeche', flaeche: 'grundstueck:x' }, { typ: 'auf_linie', linie: 'grundstueck:x' }]) {
      expect(check(change, [], {}, world)).toMatchObject({ outcome: 'unklar', value: null, reasons: [expect.stringMatching(/Haus/)] })
    }
    expect(check({ typ: 'hinweis', text: 'x' }, [], {}, world).outcome).toBe('hinweis')
  })
  it('only shows a hint', () => {
    expect(check({ typ: 'hinweis', text: 'Bäume erhalten' })).toMatchObject({ outcome: 'hinweis', text: 'Bäume erhalten', value: null })
  })
})

describe('linked points', () => {
  const max = { typ: 'max', wert: 'dachneigung', grenze: 28 }
  it('makes a rule unclear while one of them is open, but still shows value and deviation', () => {
    for (const status of ['offen', 'wartet'] as const) {
      const result = check({ ...max, offene_punkte: ['001', '002'] }, [point('001', 'geklaert'), point('002', status)])
      expect(result).toMatchObject({ outcome: 'unklar', value: 30, deviation: 2, reasons: [expect.stringMatching(/Punkt 002/)] })
    }
    expect(check({ ...max, offene_punkte: ['001'] }, [point('001', 'verworfen')]).outcome).toBe('verletzt')
  })
  it('makes a kept rule unclear as well', () => {
    expect(check({ ...max, grenze: 30, offene_punkte: ['002'] }, [point('002', 'offen')])).toMatchObject({ outcome: 'unklar', deviation: 0 })
  })
  it('does not call a rule kept while a point file cannot be read', () => {
    const state = (grenze: number, unreadPoints: string[]) => checkState(build(), { rules: [rule({ ...max, grenze })], points: [], unreadPoints })[0]!
    expect(state(30, ['punkte/9.md'])).toMatchObject({ outcome: 'unklar', value: 30, reasons: [expect.stringMatching(/punkte\/9\.md/)] })
    expect(state(28, ['punkte/9.md'])).toMatchObject({ outcome: 'verletzt', reasons: [] })
    expect(state(30, []).outcome).toBe('eingehalten')
  })
  it('counts a link from the point as well, once', () => {
    expect(check(max, [point('007', 'offen', ['r1'])]).reasons).toEqual([expect.stringMatching(/Punkt 007/)])
    expect(check({ ...max, offene_punkte: ['007'] }, [point('007', 'offen', ['r1'])]).reasons).toHaveLength(1)
    expect(check(max, [point('007', 'offen', ['anders'])]).outcome).toBe('verletzt')
  })
  it('is unclear when the point does not exist', () => {
    expect(check({ ...max, offene_punkte: ['404'] })).toMatchObject({ outcome: 'unklar', reasons: [expect.stringMatching(/404.*gibt es nicht/)] })
  })
  it('does not touch hints', () => {
    expect(check({ typ: 'hinweis', text: 'x', offene_punkte: ['001'] }, [point('001', 'offen')])).toMatchObject({ outcome: 'hinweis', reasons: [expect.stringMatching(/001/)] })
  })
})

describe('rules about areas and lines', () => {
  // The house covers x 2 to 12 and y 3 to 11.
  const zone: Vec2[] = [[0, 0], [11, 0], [11, 20], [0, 20]]
  const inside = { typ: 'innerhalb_flaeche', flaeche: 'grundstueck:plan.baufenster' }
  const outside = { ...inside, typ: 'ausserhalb_flaeche' }
  const on = (outline: Vec2[] | null) => ({ 'grundstueck:plan.baufenster': outline })
  it('measures the area that sticks out, and how far', () => {
    expect(check(inside, [], on(zone))).toMatchObject({ outcome: 'verletzt', deviationText: '8,00 m²' })
    expect(check(inside, [], on(zone)).value).toBeCloseTo(8)
    expect(check(inside, [], on(zone)).text).toMatch(/bis 1,00 m/)
    expect(check(inside, [], on([[2, 3], [12, 3], [12, 11], [2, 11]])).outcome).toBe('eingehalten')
  })
  it('measures the area that lies in a forbidden zone', () => {
    expect(check(outside, [], on([[11, 0], [20, 0], [20, 20], [11, 20]])).value).toBeCloseTo(8)
    expect(check(outside, [], on([[12, 0], [20, 0], [20, 20], [12, 20]])).outcome).toBe('eingehalten')
  })
  it('counts only the parts that the rule names', () => {
    const w = build((h) => (h.aussen = { terrassen: [{ id: 't', name: 'T', umriss: [[0, -2], [4, -2], [4, 0], [0, 0]], hoehe_ok: 0 }], treppen: [{ id: 's', von: [2, -4], bis: [2, -2], breite: 1, steigungen: 3, hoehe_von: -0.3, hoehe_bis: 0 }] }))
    const area = (bauteile?: string[]) => check({ ...outside, ...(bauteile && { bauteile }) }, [], on([[-20, -20], [30, -20], [30, 30], [-20, 30]]), w).value
    expect(area()).toBeCloseTo(80)
    expect(area(['terrassen'])).toBeCloseTo(8)
    expect(area(['aussentreppen'])).toBeCloseTo(2)
    expect(area(['haus', 'terrassen', 'aussentreppen'])).toBeCloseTo(90)
    expect(area(['dach'])).toBeCloseTo(11 * 9)
  })
  it('is unclear when the drawing is missing or no roof exists', () => {
    expect(check(inside, [], on(null))).toMatchObject({ outcome: 'unklar', value: null, reasons: [expect.stringMatching(/plan\.baufenster/)] })
    expect(check(inside, [], on([[0, 0], [5, 5]])).reasons).toEqual([expect.stringMatching(/keine Fläche/)])
    expect(check({ ...inside, bauteile: ['dach'] }, [], on(zone), build((h) => (h.dach = null))).reasons).toEqual([expect.stringMatching(/kein Dach/)])
  })

  it('sees a millimetre, but not rounding', () => {
    // The house reaches 1 mm over the edge along its 8 m side.
    expect(check(inside, [], on([[0, 0], [11.999, 0], [11.999, 20], [0, 20]]))).toMatchObject({ outcome: 'verletzt', deviationText: '0,008 m²' })
    expect(check(outside, [], on([[11.999, 0], [20, 0], [20, 20], [11.999, 20]])).outcome).toBe('verletzt')
    const turned = build((h) => (h.lage.drehung = 33))
    const around = turned.house!.geschosse[0]!.umriss.map((p) => houseToWorld(turned.house!.lage, p))
    expect(check(inside, [], on(around), turned).outcome).toBe('eingehalten')
  })
  it('sees a zone that crosses the house without a corner inside', () => {
    expect(check(outside, [], on([[5, 0], [6, 0], [6, 20], [5, 20]]))).toMatchObject({ outcome: 'verletzt', value: expect.closeTo(8) })
    expect(check(outside, [], on([[11, 0], [20, 0], [20, 20], [11, 20]])).text).toMatch(/1,00 m/)
  })
  it('is unclear for a zone without area or with crossing sides', () => {
    expect(check(outside, [], on([[0, 0], [5, 5], [10, 10]]))).toMatchObject({ outcome: 'unklar', reasons: [expect.stringMatching(/keine Fläche/)] })
    expect(check(outside, [], on([[0, 0], [20, 20], [20, 0], [0, 15]]))).toMatchObject({ outcome: 'unklar', reasons: [expect.stringMatching(/überschneiden/)] })
  })
  it('keeps a rule about parts the house does not have', () => {
    expect(check({ ...outside, bauteile: ['terrassen'] }, [], on(zone))).toMatchObject({ outcome: 'eingehalten', value: 0 })
  })
  it('gives warnings for zones and lines that should be kept', () => {
    expect(check({ ...inside, soll: true }, [], on(zone)).outcome).toBe('warnung')
    expect(check({ ...line, soll: true }, [], at([[0, 2], [20, 2]])).outcome).toBe('warnung')
  })

  const line = { typ: 'auf_linie', linie: 'grundstueck:linie' }
  const at = (points: Vec2[] | null) => ({ 'grundstueck:linie': points })
  it('wants one side of the house on the line', () => {
    expect(check(line, [], at([[0, 3], [20, 3]]))).toMatchObject({ outcome: 'eingehalten' })
    expect(check(line, [], at([[0, 2.5], [20, 2.5]]))).toMatchObject({ outcome: 'verletzt', valueText: '0,50 m' })
    expect(check({ ...line, toleranz: 0.5 }, [], at([[0, 2.5], [20, 2.5]])).outcome).toBe('eingehalten')
    // Only half of the side lies on it.
    expect(check(line, [], at([[0, 3], [7, 3]])).value).toBeCloseTo(5)
    // A line with a bend: both ends of the side touch it, the middle does not.
    expect(check(line, [], at([[0, 3], [2, 3], [7, 0], [12, 3], [20, 3]])).outcome).toBe('verletzt')
    expect(check(line, [], at(null)).outcome).toBe('unklar')
  })
  it('names the side it found, also of an upper storey or a turned house', () => {
    const w = build((h) => {
      h.geschosse[0].umriss = [[0, 1], [10, 1], [10, 8], [0, 8]]
      h.geschosse[0].oeffnungen = []
    })
    expect(check(line, [], at([[0, 3], [20, 3]]), w)).toMatchObject({ outcome: 'eingehalten', text: expect.stringMatching(/Dachgeschoss.*10,00 m/) })
    const turned = build((h) => (h.lage.drehung = 90))
    // The 10 m side runs from (2, 3) to (2, 13).
    expect(check(line, [], at([[2, 0], [2, 20]]), turned)).toMatchObject({ outcome: 'eingehalten', text: expect.stringMatching(/10,00 m/) })
  })
  it('takes a side with extra points as one', () => {
    const w = build((h) => (h.geschosse[0].umriss = [[0, 0], [1, 0], [10, 0], [10, 8], [0, 8]]))
    expect(check(line, [], at([[2, 3], [3, 3]]), w).value).toBeGreaterThan(5)
  })
  it('is never too small at long sides', () => {
    // 90 m long sides are looked at every 4.5 cm; the line bends away between two of these places.
    const w = build((h) => (h.geschosse = h.geschosse.map((g: any) => ({ ...g, umriss: [[0, 0], [90, 0], [90, 80], [0, 80]], waende: [], oeffnungen: [], treppen: [] }))))
    const bend = 2 + 45 + 0.0225
    const result = check(line, [], at([[0, 3], [bend - 0.02, 3], [bend, 2.98], [bend + 0.02, 3], [100, 3]]), w)
    expect(result.value).toBeGreaterThanOrEqual(0.02)
  })
  it('stays quick with a long line and a large house', () => {
    const long = Array.from({ length: 500 }, (_, i): Vec2 => [i, 3 + (i % 2)])
    const w = build((h) => (h.geschosse = h.geschosse.map((g: any) => ({ ...g, umriss: [[0, 0], [900, 0], [900, 800], [0, 800]], waende: [], oeffnungen: [], treppen: [] }))))
    const start = performance.now()
    expect(check(line, [], at(long), w).outcome).toBe('verletzt')
    expect(performance.now() - start).toBeLessThan(10_000)
  })
})

describe('setback', () => {
  const setback = { faktor: 0.4, mindestens: 2.5, giebel_anteil: 0.25, ueberstand_bis: 1.5, aussen_bis: 1 }
  const free = { typ: 'min', wert: 'abstandsflaeche_reserve', grenze: 0, abstandsflaeche: setback }
  // 1 m to the south boundary at y = -20.
  const near = (change: (h: any) => void = () => {}) => build((h) => { h.lage.bezugspunkt = [0, -19]; change(h) })
  const street = { ...free, abstandsflaeche: { ...setback, bis: 'grundstueck:strasse' } }
  it('uses the area the rule names instead of the plot', () => {
    expect(references(rule(street))).toEqual(['grundstueck:strasse'])
    expect(check(free, [], {}, near())).toMatchObject({ outcome: 'verletzt', value: expect.closeTo(-1.5) })
    const wide: Vec2[] = [[-20, -25], [30, -25], [30, 30], [-20, 30]]
    expect(check(street, [], { 'grundstueck:strasse': wide }, near())).toMatchObject({ outcome: 'eingehalten', value: expect.closeTo(3.5) })
  })
  it.each([[null], [[[0, 0], [5, 5]] as Vec2[]], [[[0, 0], [20, 20], [20, 0], [0, 15]] as Vec2[]]])('is unclear when that area is %j', (geometry) => {
    expect(check(street, [], { 'grundstueck:strasse': geometry })).toMatchObject({ outcome: 'unklar', value: null, reasons: [expect.stringMatching(/strasse/)] })
  })
  it('is unclear when only a high terrace is too close', () => {
    const terrace = (hoehe_ok: number) => (h: any) => {
      h.lage.bezugspunkt = [0, -14]
      h.aussen = { terrassen: [{ id: 't', name: 'Terrasse', umriss: [[0, -5], [10, -5], [10, 0], [0, 0]], hoehe_ok }] }
    }
    expect(check(free, [], {}, near(terrace(2)))).toMatchObject({ outcome: 'unklar', value: expect.closeTo(3.5), reasons: [expect.stringMatching(/Terrasse/)] })
    expect(check(free, [], {}, near(terrace(0))).outcome).toBe('eingehalten')
    // The house itself is too close as well: that stays a violation.
    const both = near((h) => { terrace(2)(h); h.lage.bezugspunkt = [0, -19]; h.aussen.terrassen[0].umriss = [[0, -0.5], [10, -0.5], [10, 0], [0, 0]] })
    expect(check(free, [], {}, both)).toMatchObject({ outcome: 'verletzt', reasons: [] })
  })
})

describe('reading rule files', () => {
  it('reads all types with their defaults', () => {
    const result = parse(
      { ...base, id: 'a', typ: 'max', wert: 'grz_haus', grenze: 0.4 }, { ...base, id: 'b', typ: 'hinweis', text: 'x', notiz: 'intern' },
      { ...base, id: 'c', typ: 'auf_linie', linie: 'grundstueck:a.b' },
    )
    expect(result).toMatchObject({ ok: true, value: [{ offene_punkte: [], soll: false }, { typ: 'hinweis' }, { toleranz: 0.01 }] })
    expect(JSON.stringify(result)).not.toContain('intern')
  })
  it.each<[object, RegExp]>([
    [{ typ: 'max', wert: 'quatsch', grenze: 1 }, /^regeln\.0\.wert: /],
    [{ typ: 'max', wert: 'dachform', grenze: 1 }, /^regeln\.0\.wert: /],
    [{ typ: 'max', wert: 'grz_haus' }, /^regeln\.0\.grenze: /],
    [{ typ: 'max', wert: 'grz_haus', grenze: '0,4' }, /^regeln\.0\.grenze: /],
    [{ typ: 'maximum', wert: 'grz_haus', grenze: 1 }, /^regeln\.0\.typ: /],
    [{ typ: 'bereich', wert: 'dachneigung', von: 40, bis: 30 }, /^regeln\.0\.bis: /],
    [{ typ: 'auswahl', wert: 'dachform', erlaubt: [] }, /^regeln\.0\.erlaubt: /],
    [{ typ: 'auswahl', wert: 'dachform', erlaubt: ['zeltdach'] }, /^regeln\.0\.erlaubt: /],
    [{ typ: 'auswahl', wert: 'geschosse', erlaubt: ['zwei'] }, /^regeln\.0\.erlaubt: /],
    [{ typ: 'auswahl', wert: 'dachdeckung', erlaubt: [3] }, /^regeln\.0\.erlaubt: /],
    [{ typ: 'innerhalb_flaeche', flaeche: 'baufenster' }, /^regeln\.0\.flaeche: /],
    [{ typ: 'innerhalb_flaeche', flaeche: 'grundstueck:../x' }, /^regeln\.0\.flaeche: /],
    [{ typ: 'max', wert: 'grz_haus', grenze: 1, sol: true }, /sol/],
    [{ typ: 'max', wert: 'grz_haus', grenze: 1, status: 'geraten' }, /^regeln\.0\.status: /],
    [{ typ: 'max', wert: 'grz_haus', grenze: 1, quelle: '' }, /^regeln\.0\.quelle: /],
    [{ typ: 'min', wert: 'abstandsflaeche_reserve', grenze: 0 }, /^regeln\.0\.abstandsflaeche: /],
    [{ typ: 'max', wert: 'grz_haus', grenze: 1, abstandsflaeche: { faktor: 0.4, mindestens: 2, giebel_anteil: 0, ueberstand_bis: 1, aussen_bis: 1 } }, /^regeln\.0\.abstandsflaeche: /],
  ])('names the field that is wrong in %j', (change, message) => {
    const result = parse({ ...base, ...change })
    expect(result.ok ? [] : result.errors).toEqual(expect.arrayContaining([expect.stringMatching(message)]))
  })
  it('refuses the same id twice, and other files', () => {
    const hint = { ...base, typ: 'hinweis', text: 'x' }
    expect(parse(hint, hint)).toEqual({ ok: false, errors: [expect.stringMatching(/„r1“ kommt mehrfach/)] })
    expect(parseRules('[]').ok).toBe(false)
    expect(parseRules('').ok).toBe(false)
  })
  it('reads a rule set and picks the kind of area', () => {
    const set: any = { format: 1, land: 'xx', name: 'Land', fassung: '2026', gebiete: { a: 'A', b: 'B' }, regeln: [
      { ...base, typ: 'hinweis', text: 'nur a', gebiete: ['a'] }, { ...base, typ: 'hinweis', text: 'nur b', gebiete: ['b'] }, { ...base, id: 'r2', typ: 'hinweis', text: 'immer' },
    ] }
    const texts = (gebiet: string) => {
      const result = parseRuleSet(JSON.stringify(set), gebiet)
      return result.ok ? result.value.rules.map((r) => r.typ === 'hinweis' && r.text) : result.errors
    }
    expect(texts('a')).toEqual(['nur a', 'immer'])
    expect(texts('b')).toEqual(['nur b', 'immer'])
    expect(texts('c')).toEqual([expect.stringMatching(/„c“.*a, b/)])
    set.regeln[0]!.gebiete = ['weg']
    expect(texts('a')).toEqual([expect.stringMatching(/„weg“/)])
    // Both in the same kind of area.
    set.regeln[0]!.gebiete = ['b']
    expect(texts('b')).toEqual([expect.stringMatching(/„r1“ kommt mehrfach/)])
  })
})

describe('geometries of the plot file', () => {
  const raw = { grundstueck: { grenze: [[0, 0], [1, 0], [1, 1]] }, plan: { linie: [[0, 0, 300], [1, 1, 301]], name: 'x', kurz: [[0, 0]], fern: [[0, 0], [5e6, 0]] } }
  it('finds lists of points by their path', () => {
    expect(reference(raw, 'grundstueck:grundstueck.grenze')).toEqual([[0, 0], [1, 0], [1, 1]])
    expect(reference(raw, 'grundstueck:plan.linie')).toEqual([[0, 0], [1, 1]])
  })
  it.each(['plan.fehlt', 'plan.name', 'plan.kurz', 'plan.fern', 'plan', 'plan.name.length', 'constructor', '__proto__', 'plan.linie.0'])('finds nothing at %s', (path) => {
    expect(reference(raw, `grundstueck:${path}`)).toBeNull()
  })
})

describe('comparing results', () => {
  it('lists rules whose result or value differs', () => {
    const rules = [rule({ id: 'a', typ: 'max', wert: 'dachneigung', grenze: 30 }), rule({ id: 'b', typ: 'max', wert: 'geschosse', grenze: 2 }), rule({ id: 'c', typ: 'min', wert: 'kniestock', grenze: 0.5 })]
    const results = (change?: (h: any) => void) => checkRules(build(change), rules, [])
    expect(compareResults(results(), results())).toEqual([])
    expect(compareResults(results(), results((h) => { h.dach.neigung = 35; h.dach.kniestock = 1.2 }))).toEqual([
      { id: 'a', title: 'Regel', before: 'eingehalten (30°)', after: 'verletzt (35°)' }, { id: 'c', title: 'Regel', before: 'eingehalten (1,00 m)', after: 'eingehalten (1,20 m)' },
    ])
    expect(compareResults(results(), results((h) => (h.dach = null)))[0]).toMatchObject({ after: 'unklar' })
  })
})
