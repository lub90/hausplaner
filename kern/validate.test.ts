import { describe, expect, it } from 'vitest'
import { testHouse, testPlot } from './testhouse.ts'
import { parseHouse, parsePlot, parseProject } from './validate.ts'

const line = [[0, 0], [1, 0], [2, 0]]
const gable = (abstand: number, hoehe: number) => ({ id: 'giebel', wand: 'dg-o', art: 'fenster', abstand, breite: 1, hoehe })
const open = (hoehe: number) => ({ id: 'offen', wand: 'dg-s', art: 'tuer', abstand: 2, breite: 1, hoehe })

const landing = { umriss: [[0, 0], [1, 0], [1, 1]], von: [0, 0], bis: [1, 0], steigungen: 3 }
const shed = { name: 'N', umriss: [[0, 0], [3, 0], [3, 3]], hoehe_ok: 0, hoehe: 2.5 }
const many = (count: number, part: object) => Array.from({ length: count }, (_, i) => ({ id: `teil-${i}`, ...part }))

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
    ['window under the low end of a gable', (h) => (h.geschosse[1].oeffnungen = [gable(0.35, 1.5)]), /„giebel“ ist höher/],
    ['window under the other low end', (h) => (h.geschosse[1].oeffnungen = [gable(6.2, 1.5)]), /„giebel“ ist höher/],
    ['opening above an open wall', (h) => Object.assign(h, { dach: null }) && (h.geschosse[1].oeffnungen = [open(2.6)]), /„offen“ ist höher/],
    ['roof on an unknown storey', (h) => (h.dach.geschoss = 'x'), /„dach“: Geschoss „x“/],
    ['room without area', (h) => (h.geschosse[0].raeume = [{ id: 'r', name: 'R', umriss: line }]), /„r“ hat keine Fläche/],
    ['terrace without area', (h) => (h.aussen = { terrassen: [{ id: 't', name: 'T', umriss: line, hoehe_ok: 0 }] }), /„t“ hat keine Fläche/],
    ['outside stair without length', (h) => (h.aussen = { treppen: [{ id: 's', von: [1, 1], bis: [1, 1], breite: 1, steigungen: 3, hoehe_von: 0, hoehe_bis: 1 }] }), /„s“ hat keine Länge/],
    ['wall without thickness', (h) => (h.geschosse[0].waende[0].staerke = 0), /waende\.0\.staerke/],
    ['stair with one step', (h) => (h.geschosse[0].treppen[0].steigungen = 1), /steigungen/],
    ['stair with absurdly many steps', (h) => (h.geschosse[0].treppen[0].steigungen = 1e9), /steigungen/],
    ['wall of absurd length', (h) => (h.geschosse[0].waende[0].bis = [1e9, 0.15]), /waende\.0\.bis/],
    ['wall of absurd thickness', (h) => (h.geschosse[0].waende[0].staerke = 101), /staerke/],
    ['storey of absurd height', (h) => (h.geschosse[1].hoehe_ok = 101), /hoehe_ok/],
    ['house of absurd altitude', (h) => (h.lage.ok_eg_nn = 9001), /ok_eg_nn/],
    ['more than a full turn', (h) => (h.lage.drehung = 361), /drehung/],
    ['absurd overhang', (h) => (h.dach.ueberstand = 11), /ueberstand/],
    ['outline with too many points', (h) => (h.geschosse[0].umriss = Array.from({ length: 501 }, (_, i) => [i, i * i / 1000])), /umriss/],
    ['outline with two points', (h) => (h.geschosse[0].umriss = [[0, 0], [1, 1]]), /umriss/],
    ['another format version', (h) => (h.format = 2), /format/],
    ['text instead of a number', (h) => (h.lage.drehung = '10'), /lage\.drehung/],
    ['outline without area', (h) => (h.geschosse[0].umriss = [[0, 0], [1, 0], [2, 0]]), /keine Fläche/],
    ['too many dormers', (h) => (h.dach.gauben = many(21, { seite: 'klein', abstand: 1, breite: 1, hoehe: 2 })), /gauben/],
    ['too many landings', (h) => (h.geschosse[0].treppen[0].podeste = Array(11).fill(landing)), /podeste/],
    ['landing flight without steps', (h) => (h.geschosse[0].treppen[0].podeste = [{ ...landing, steigungen: 0 }]), /podeste\.0\.steigungen/],
    ['too many outbuildings', (h) => (h.aussen = { nebengebaeude: many(21, shed) }), /nebengebaeude/],
    ['ground floor window in a dormer', (h) => {
      h.dach.gauben = [{ id: 'gaube', seite: 'klein', abstand: 3, breite: 4, zurueck: 0.5, hoehe: 2.3 }]
      h.geschosse[0].oeffnungen.push({ id: 'blick', wand: 'gaube', art: 'fenster', abstand: 1, breite: 1, hoehe: 0.4, bruestung: 1.6 })
    }, /Wand „gaube“ gibt es/],
    ['window in the cheek of a dormer', (h) => {
      h.dach.gauben = [{ id: 'gaube', seite: 'klein', abstand: 3, breite: 4, zurueck: 0.5, hoehe: 2.3 }]
      h.geschosse[1].oeffnungen = [{ id: 'blick', wand: 'gaube-a', art: 'fenster', abstand: 0.1, breite: 0.2, hoehe: 0.2, bruestung: 1.8 }]
    }, /Wand „gaube-a“ gibt es/],
    ['too many storeys', (h) => (h.geschosse = Array.from({ length: 21 }, (_, i) => ({ ...h.geschosse[1], id: `g${i}`, waende: [], hoehe_ok: i }))), /geschosse/],
    ['too many openings', (h) => (h.geschosse[0].oeffnungen = many(2001, { wand: 'eg-s', art: 'tuer', abstand: 1, breite: 1, hoehe: 2 })), /oeffnungen/],
    ['too many walls in an outbuilding', (h) => (h.aussen = { nebengebaeude: [{ id: 'n', ...shed, waende: many(201, { von: [0, 0], bis: [3, 0], staerke: 0.1 }) }] }), /nebengebaeude\.0\.waende/],
    ['too many openings in an outbuilding', (h) => (h.aussen = { nebengebaeude: [{ id: 'n', ...shed, oeffnungen: many(501, { wand: 'x', art: 'tuer', abstand: 1, breite: 1, hoehe: 2 }) }] }), /nebengebaeude\.0\.oeffnungen/],
    ['too many posts', (h) => (h.aussen = { nebengebaeude: [{ id: 'n', ...shed, stuetzen: many(101, { ort: [0, 0] }) }] }), /stuetzen/],
    ['outbuilding with too many corners', (h) => (h.aussen = { nebengebaeude: [{ id: 'n', ...shed, umriss: Array.from({ length: 51 }, (_, i) => [i, i * i]) }] }), /umriss/],
    ['opening of an outbuilding with a taken id', (h) => (h.aussen = { nebengebaeude: [{ id: 'n', ...shed, waende: [{ id: 'nw', von: [0, 0], bis: [3, 0], staerke: 0.1 }], oeffnungen: [{ id: 'tuer', wand: 'nw', art: 'tuer', abstand: 1, breite: 1, hoehe: 2 }] }] }), /„tuer“ kommt mehrfach/],
  ])('%s', (_, change, message) => expect(errors(change)).toMatch(message))

  it('refuses layers that would give a wrong shell height', () => {
    const layers = (schichten: unknown) => errors((h) => (h.bodenaufbauten = [{ id: 'b', name: 'B', schichten }]))
    const layer = { material: 'Beton', dicke: 0.2, rohbau: true }
    expect(layers(Array(50).fill(layer))).toBe('')
    for (const wrong of [[], Array(51).fill(layer), [{ ...layer, rohbau: 'false' }], [{ ...layer, rohbau: 1 }], [{ ...layer, dicke: 0 }], [{ ...layer, dicke: -0.1 }]]) {
      expect(layers(wrong)).toMatch(/schichten/)
    }
  })
  it('takes houses as large as the limits', () => {
    const house = (change: (h: any) => void) => errors((h) => { delete h.dach; change(h) })
    const holes = (count: number, wand: string) => many(count, { wand, art: 'fenster', breite: 0.002, hoehe: 1 }).map((o: any, i: number) => ({ ...o, abstand: i * 0.0045 }))
    expect(house((h) => (h.geschosse = Array.from({ length: 20 }, (_, i) => ({ ...h.geschosse[1], id: `g${i}`, waende: [], hoehe_ok: i * 3 }))))).toBe('')
    expect(house((h) => (h.geschosse[0].oeffnungen = holes(2000, 'eg-s')))).toBe('')
    const walls = many(200, { von: [0, 0], bis: [3, 0], staerke: 0.1 }).map((w, i) => ({ ...w, id: `wand-${i}` }))
    expect(house((h) => (h.aussen = { nebengebaeude: [{ id: 'n', ...shed, waende: walls, oeffnungen: holes(500, 'wand-0') }] }))).toBe('')
  })
  it('names each of very many overlapping openings once', () => {
    const found = errors((h) => (h.geschosse[0].oeffnungen = many(2000, { wand: 'eg-s', art: 'fenster', abstand: 1, breite: 1, hoehe: 1 })))
    expect(found.split('\n')).toHaveLength(1999)
  })
  it('takes up to 200 walls in a storey', () => {
    // Surfaces are cut at every wall, in the page itself.
    const walls = (count: number) => {
      const house: any = testHouse()
      const [wall] = house.geschosse[1].waende
      while (house.geschosse[1].waende.length < count) house.geschosse[1].waende.push({ ...wall, id: `w${house.geschosse[1].waende.length}` })
      return parseHouse(JSON.stringify(house))
    }
    expect(walls(200).ok).toBe(true)
    expect(walls(201)).toEqual({ ok: false, errors: [expect.stringMatching(/waende/)] })
  })
  it('refuses outlines whose sides cross', () => {
    const bow = [[0, 0], [10, 8], [10, 0], [0, 6]]
    expect(errors((h) => (h.geschosse[0].umriss = bow))).toMatch(/eg.*überschneidet/)
    expect(errors((h) => (h.geschosse[0].raeume = [{ id: 'r', name: 'R', umriss: bow }]))).toMatch(/„r“.*überschneidet/)
    expect(errors((h) => (h.aussen = { terrassen: [{ id: 't', name: 'T', umriss: bow, hoehe_ok: 0 }] }))).toMatch(/„t“.*überschneidet/)
    // Two parts that meet in one corner, once the outline has been there before.
    expect(errors((h) => (h.geschosse[0].umriss = [[0, 0], [5, 4], [10, 0], [10, 8], [5, 4], [0, 8]]))).toMatch(/eg.*überschneidet/)
    // A corner that touches the middle of another side, earlier in the list or later.
    const touching = [[0, 0], [10, 0], [10, 8], [5, 0], [0, 8]]
    for (let i = 0; i < touching.length; i++) {
      expect(errors((h) => (h.geschosse[0].umriss = [...touching.slice(i), ...touching.slice(0, i)]))).toMatch(/eg.*überschneidet/)
    }
    // Points that repeat, also the first one at the end, are no mistake.
    expect(errors((h) => (h.geschosse[0].umriss = [[0, 0], [10, 0], [10, 0], [10, 8], [0, 8], [0, 0]]))).toBe('')
    const plot: any = testPlot()
    plot.grundstueck.grenze = [[-20, -20], [30, 30], [30, -20], [-20, 25]]
    expect(parsePlot(JSON.stringify(plot))).toEqual({ ok: false, errors: [expect.stringMatching(/grenze.*überschneidet/)] })
  })
  it('allows a high window under the ridge', () => {
    expect(errors((h) => (h.geschosse[1].oeffnungen = [gable(3.35, 2.9)]))).toBe('')
  })

  it('allows values at the limits', () => {
    const change = (h: any) => {
      h.lage = { bezugspunkt: [1000, -1000], drehung: -360, ok_eg_nn: 9000 }
      h.geschosse[0].treppen[0].steigungen = 100
      h.dach.ueberstand = 10
    }
    expect(errors(change)).toBe('')
  })

  it.each([8.5, 6.5])('allows a window that touches another one, at %d m', (abstand) => {
    const change = (h: any) =>
      h.geschosse[0].oeffnungen.push({ id: 'daneben', wand: 'eg-s', art: 'fenster', abstand, breite: 0.5, hoehe: 2.2 })
    expect(errors(change)).toBe('')
  })

  it('takes walls without a roof as 2.5 m high', () => {
    expect(errors((h) => Object.assign(h, { dach: null }) && (h.geschosse[1].oeffnungen = [open(2.4)]))).toBe('')
  })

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
  it.each<[string, (p: any) => void, RegExp]>([
    ['a neighbour without area', (p) => (p.nachbargebaeude[0].grundriss = line), /„Nachbar“ hat keine Fläche/],
    ['a boundary without area', (p) => (p.grundstueck.grenze = line), /„grenze“ hat keine Fläche/],
    ['map coordinates among local ones', (p) => (p.gelaende_hoehenpunkte[0] = [500000, 5000000, 100]), /gelaende_hoehenpunkte\.0\.0/],
  ])('refuses %s', (_, change, message) => {
    const raw = testPlot()
    change(raw)
    const result = parsePlot(JSON.stringify(raw))
    expect(result.ok ? '' : result.errors.join('\n')).toMatch(message)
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

it('takes the place for the sun as given, and assumes none', () => {
  const place = (standort?: object) => parseProject(JSON.stringify({ format: 1, name: 'P', grundstueck: 'g.json', standort }))
  expect(place()).toMatchObject({ value: { standort: null } })
  for (const edge of [{ breite: -90, laenge: -180 }, { breite: 90, laenge: 180 }]) expect(place(edge)).toMatchObject({ ok: true })
  for (const beyond of [{ breite: -91, laenge: 0 }, { breite: 0, laenge: -181 }]) expect(place(beyond)).toMatchObject({ ok: false })
  expect(place({ breite: 48, laenge: 9 })).toMatchObject({ value: { standort: { breite: 48, laenge: 9, zeitzone: 'Europe/Berlin' } } })
  for (const wrong of [{ breite: 91, laenge: 9 }, { breite: 48, laenge: 181 }, { breite: 48 }, { breite: 48, laenge: 9, hoehe: 3 }]) expect(place(wrong)).toMatchObject({ ok: false })
  expect(place({ breite: 48, laenge: 9, zeitzone: 'Europa/Berlin' })).toMatchObject({ ok: false, errors: [expect.stringMatching(/standort.zeitzone: .*Europe\/Berlin/)] })
})
