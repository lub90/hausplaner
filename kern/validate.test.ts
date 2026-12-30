import { describe, expect, it } from 'vitest'
import { testHouse, testPlot } from './testhouse.ts'
import { parseHouse, parsePlot, parseProject } from './validate.ts'

function errors(change: (h: any) => void): string {
  const raw = testHouse()
  change(raw)
  const result = parseHouse(JSON.stringify(raw))
  return result.ok ? '' : result.errors.join('\n')
}

it('accepts the test house', () => expect(errors(() => {})).toBe(''))

describe('house errors', () => {
  it.each<[string, (h: any) => void, RegExp]>([
    ['unknown field', (h) => (h.lage.hoehe = 3), /lage.*hoehe/s],
    ['missing field', (h) => delete h.lage.drehung, /lage\.drehung/],
    ['duplicate id', (h) => (h.geschosse[1].waende[0].id = 'eg-s'), /„eg-s“ kommt mehrfach/],
    ['opening on an unknown wall', (h) => (h.geschosse[0].oeffnungen[0].wand = 'x'), /Wand „x“ gibt es/],
    ['opening past the wall end', (h) => (h.geschosse[0].oeffnungen[0].abstand = 9), /ragt über das Ende/],
    ['opening higher than the wall', (h) => (h.geschosse[0].oeffnungen[0].hoehe = 2.8), /höher als die Wand/],
    ['overlapping openings', (h) => (h.geschosse[0].oeffnungen[1].abstand = 4.5), /überschneiden sich/],
    ['stair to an unknown storey', (h) => (h.geschosse[0].treppen[0].nach = 'x'), /Geschoss „x“ gibt es nicht/],
    ['stair to its own storey', (h) => (h.geschosse[0].treppen[0].nach = 'eg'), /höheres Geschoss/],
    ['stair without length', (h) => (h.geschosse[0].treppen[0].bis = [2, 6]), /Treppe „treppe“ hat keine Länge/],
    ['wall without length', (h) => (h.geschosse[0].waende[0].bis = [0.15, 0.15]), /Wand „eg-s“ hat keine Länge/],
    ['storeys out of order', (h) => (h.geschosse[1].hoehe_ok = 0.2), /muss höher liegen/],
    ['roof below the top storey', (h) => (h.dach.geschoss = 'eg'), /obersten Geschoss/],
    ['roof over an L shape', (h) => (h.geschosse[1].umriss = [[0, 0], [10, 0], [10, 4], [5, 4], [5, 8], [0, 8]]), /rechteckigen/],
    ['pitched roof without slope', (h) => (h.dach.neigung = 0), /Neigung/],
    ['hip roof across', (h) => Object.assign(h.dach, { form: 'walmdach', firstrichtung: 'y' }), /längeren Seite/],
    ['unknown floor', (h) => (h.geschosse[0].raeume = [{ id: 'r', name: 'R', umriss: [[1, 1], [2, 1], [2, 2]], bodenaufbau: 'x' }]), /Bodenaufbau „x“/],
    ['outline without area', (h) => (h.geschosse[0].umriss = [[0, 0], [1, 0], [2, 0]]), /keine Fläche/],
  ])('%s', (_, change, message) => expect(errors(change)).toMatch(message))

  it('allows a window above another one', () => {
    const change = (h: any) => {
      h.geschosse[0].oeffnungen[1].hoehe = 1
      h.geschosse[0].oeffnungen.push({ id: 'oben', wand: 'eg-s', art: 'fenster', abstand: 7, breite: 1.5, hoehe: 1, bruestung: 1.5 })
    }
    expect(errors(change)).toBe('')
  })
})

it('names empty and broken files', () => {
  expect(parseHouse('  ')).toEqual({ ok: false, errors: ['Die Datei ist leer.'] })
  expect(parseHouse('{"format": 1,')).toMatchObject({ ok: false, errors: [expect.stringMatching(/Kein gültiges JSON/)] })
})

it('reads files with a byte order mark', () => {
  expect(parseHouse('\uFEFF' + JSON.stringify(testHouse())).ok).toBe(true)
})

describe('plot', () => {
  it('accepts the test plot with an unknown neighbour height', () => {
    expect(parsePlot(JSON.stringify(testPlot())).ok).toBe(true)
  })
  it('refuses height points on one line', () => {
    const raw = testPlot()
    raw.gelaende_hoehenpunkte = [[0, 0, 1], [1, 1, 2], [2, 2, 3]]
    expect(parsePlot(JSON.stringify(raw))).toMatchObject({ ok: false, errors: [expect.stringMatching(/auf einer Linie/)] })
  })
})

it('treats a project as confidential unless it says otherwise', () => {
  const base = { format: 1, name: 'P', grundstueck: 'g.json' }
  expect(parseProject(JSON.stringify(base))).toMatchObject({ value: { vertraulich: true } })
  expect(parseProject(JSON.stringify({ ...base, vertraulich: false }))).toMatchObject({ value: { vertraulich: false } })
})
