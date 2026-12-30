import { describe, expect, it } from 'vitest'
import { compareHouses } from './compare.ts'
import type { House } from './schema.ts'
import { testHouse } from './testhouse.ts'
import { parseHouse } from './validate.ts'

function build(change: (house: any) => void = () => {}): House {
  const raw: any = testHouse()
  raw.geschosse[0].raeume = [
    { id: 'wohnen', name: 'Wohnen', umriss: [[0.3, 0.3], [5, 0.3], [5, 7.7], [0.3, 7.7]] },
    { id: 'kueche', name: 'Küche', umriss: [[5.1, 0.3], [9.7, 0.3], [9.7, 7.7], [5.1, 7.7]] },
  ]
  raw.bodenaufbauten = [{ id: 'fb', name: 'Fußboden', schichten: [{ material: 'Estrich', dicke: 0.06 }] }]
  raw.aussen = { terrassen: [{ id: 'terrasse', name: 'Terrasse', umriss: [[0, -4], [4, -4], [4, 0], [0, 0]], hoehe_ok: -0.05 }], treppen: [{ id: 'stufen', von: [5, -2], bis: [5, 0], breite: 1.2, steigungen: 2, hoehe_von: -0.3, hoehe_bis: 0 }] }
  change(raw)
  const result = parseHouse(JSON.stringify(raw))
  if (!result.ok) throw new Error(result.errors.join('\n'))
  return result.value
}
const compare = (change: (house: any) => void) => compareHouses(build(), build(change))

describe('comparison', () => {
  it('finds nothing between equal houses', () => expect(compare(() => {})).toEqual([]))

  it('names a changed mark for the living area', () => {
    const changes = compare((h) => {
      h.geschosse[0].raeume[0].wohnflaeche = 'halb'
      h.aussen.terrassen[0].wohnflaeche = false
    })
    expect(changes.map((c) => [c.id, c.fields])).toEqual([
      ['wohnen', [{ label: 'Zählt als Wohnfläche', before: 'voll', after: 'zur Hälfte' }]],
      ['terrasse', [{ label: 'Zählt als Wohnfläche', before: 'ja', after: 'nein' }]],
    ])
  })

  it('ignores another first corner, another direction and differences below half a millimetre', () => {
    expect(
      compare((h) => {
        const [eg] = h.geschosse
        const room = eg.raeume[0]
        room.umriss = [room.umriss[2], room.umriss[1], room.umriss[0], room.umriss[3]]
        eg.umriss = [...eg.umriss.slice(1), eg.umriss[0]]
        // Same wall drawn the other way round; the openings stay where they are.
        const wall = eg.waende[0]
        ;[wall.von, wall.bis] = [wall.bis, wall.von]
        for (const o of eg.oeffnungen) o.abstand = 9.7 - o.abstand - o.breite
        h.geschosse[1].hoehe_ok = 3.0004
      }),
    ).toEqual([])
  })

  it('reports a moved window with old and new place', () => {
    expect(compare((h) => (h.geschosse[0].oeffnungen[1].abstand = 6.5))).toEqual([
      {
        kind: 'Fenster', id: 'fenster', name: null, storey: 'Erdgeschoss', change: 'moved',
        fields: [{ label: 'Mitte', before: '(7,90; 0,15)', after: '(7,40; 0,15)' }],
      },
    ])
  })

  it('reports changed dimensions', () => {
    expect(compare((h) => (h.geschosse[0].oeffnungen[1].breite = 2))).toMatchObject([
      { id: 'fenster', change: 'changed', fields: [{ label: 'Breite', before: '1,50 m', after: '2,00 m' }, { label: 'Mitte' }] },
    ])
    expect(compare((h) => (h.geschosse[0].waende[1].staerke = 0.365))).toMatchObject([
      { kind: 'Wand', id: 'eg-o', change: 'changed', fields: [{ label: 'Stärke', before: '0,30 m', after: '0,365 m' }] },
    ])
  })

  it('compares rooms with area and outer dimensions', () => {
    const [room, ...rest] = compare((h) => (h.geschosse[0].raeume[0].umriss = [[0.3, 0.3], [4, 0.3], [4, 7.7], [0.3, 7.7]]))
    expect(rest).toEqual([])
    // 4.7 × 7.4 = 34.78 and 3.7 × 7.4 = 27.38
    expect(room).toEqual({
      kind: 'Raum', id: 'wohnen', name: 'Wohnen', storey: 'Erdgeschoss', change: 'changed',
      fields: [
        { label: 'Fläche des Umrisses', before: '34,78 m²', after: '27,38 m²' },
        { label: 'Außenmaße x × y', before: '4,70 × 7,40 m', after: '3,70 × 7,40 m' },
      ],
    })
  })

  it('says that only the form differs when area and size are equal, also next to another change', () => {
    const shape = (h: any, points: number[][]) => (h.geschosse[0].raeume[0].umriss = points)
    const corner = [[0.3, 0.3], [5, 0.3], [5, 6.7], [4, 6.7], [4, 7.7], [0.3, 7.7]]
    const mirrored = [[0.3, 0.3], [5, 0.3], [5, 7.7], [1.3, 7.7], [1.3, 6.7], [0.3, 6.7]]
    const form = { label: 'Form', before: '6 Ecken', after: '6 Ecken, anders angeordnet' }
    const before = build((h) => shape(h, corner))
    expect(compareHouses(before, build((h) => shape(h, mirrored)))).toMatchObject([{ id: 'wohnen', change: 'changed', fields: [form] }])
    const renamed = build((h) => {
      shape(h, mirrored)
      h.geschosse[0].raeume[0].name = 'Salon'
    })
    expect(compareHouses(before, renamed)[0]!.fields).toEqual([{ label: 'Name', before: 'Wohnen', after: 'Salon' }, form])
  })

  it('notices one more corner, and a new form at another place', () => {
    const shape = (points: number[][]) => build((h) => (h.geschosse[0].raeume[0].umriss = points))
    const three = [[0.3, 0.3], [5, 0.3], [5, 7.7]]
    expect(compareHouses(shape(three), shape([...three, [0.3, 7.7]]))).toMatchObject([{ id: 'wohnen', change: 'changed' }])
    const corner = [[0.3, 0.3], [4, 0.3], [4, 6.7], [3, 6.7], [3, 7.7], [0.3, 7.7]]
    const mirrored = [[0.4, 0.3], [4.1, 0.3], [4.1, 7.7], [1.4, 7.7], [1.4, 6.7], [0.4, 6.7]]
    expect(compareHouses(shape(corner), shape(mirrored))[0]).toMatchObject({ change: 'changed', fields: [{ label: 'Kleinste Ecke' }, { label: 'Form' }] })
  })

  it('leaves out values that differ by less than half a millimetre next to a real change', () => {
    expect(compare((h) => (h.geschosse[0].raeume[0].umriss = [[0.3004, 0.3], [4, 0.3], [4, 7.7], [0.3004, 7.7]]))[0]!.fields.map((f) => f.label)).toEqual([
      'Fläche des Umrisses', 'Außenmaße x × y',
    ])
  })

  it('reports a notch with the new area', () => {
    const notch = [[0.3, 0.3], [5, 0.3], [5, 7.7], [2.3, 7.7], [2.3, 6.7], [1.3, 6.7], [1.3, 7.7], [0.3, 7.7]]
    expect(compare((h) => (h.geschosse[0].raeume[0].umriss = notch))).toMatchObject([
      { id: 'wohnen', change: 'changed', fields: [{ label: 'Fläche des Umrisses', before: '34,78 m²', after: '33,78 m²' }] },
    ])
  })

  it.each([0.0002, 0.0004, -0.0004])('does not count an outline corner shifted by %f m', (d) => {
    for (const pick of [(h: any) => h.geschosse[0].raeume[0], (h: any) => h.geschosse[0], (h: any) => h.aussen.terrassen[0]]) {
      // Every corner once, also those that share the smallest x.
      for (let i = 0; i < 4; i++) for (const axis of [0, 1]) {
        expect(compare((h) => (pick(h).umriss = pick(h).umriss.map((p: number[], k: number) => (k === i ? p.map((v, a) => (a === axis ? v + d : v)) : p))))).toEqual([])
      }
    }
  })

  it('counts a millimetre', () => {
    expect(compare((h) => (h.geschosse[0].waende[1].staerke = 0.301))).toMatchObject([{ fields: [{ before: '0,30 m', after: '0,301 m' }] }])
    expect(compare((h) => (h.geschosse[0].oeffnungen[1].abstand = 7.001))).toMatchObject([{ fields: [{ before: '(7,90; 0,15)', after: '(7,901; 0,15)' }] }])
    expect(compare((h) => (h.geschosse[0].raeume[0].umriss[2][0] = 5.001))).toMatchObject([{ id: 'wohnen', change: 'changed' }])
  })

  it('pairs the ends of a wall by their place', () => {
    const wall = (bis: number[], von = [5, 0.3]) => build((h) => h.geschosse[0].waende.push({ id: 'innen', von, bis, staerke: 0.1 }))
    expect(compareHouses(wall([5, 7.7]), wall([4.99, 7.7]))).toMatchObject([
      { id: 'innen', fields: [{ label: 'Ende', before: '(5,00; 7,70)', after: '(4,99; 7,70)' }] },
    ])
    expect(compareHouses(wall([5, 7.7]), wall([6, 7.7], [6, 0.3]))).toMatchObject([
      { id: 'innen', change: 'moved', fields: [{ label: 'Anfang', after: '(6,00; 0,30)' }, { label: 'Ende', after: '(6,00; 7,70)' }] },
    ])
  })

  it('calls a shifted room moved', () => {
    const [room] = compare((h) => (h.geschosse[0].raeume[1].umriss = [[5.0, 0.3], [9.6, 0.3], [9.6, 7.7], [5.0, 7.7]]))
    expect(room).toMatchObject({ id: 'kueche', change: 'moved', fields: [{ label: 'Kleinste Ecke', before: '(5,10; 0,30)', after: '(5,00; 0,30)' }] })
  })

  it('reports added and removed parts', () => {
    const list = compare((h) => {
      h.geschosse[0].oeffnungen.pop()
      h.geschosse[0].waende.push({ id: 'innen', von: [5, 0.3], bis: [5, 7.7], staerke: 0.1 })
      h.dach = null
    })
    expect(list.map((d) => [d.change, d.kind, d.id])).toEqual([
      ['added', 'Wand', 'innen'],
      ['removed', 'Fenster', 'fenster'],
      ['removed', 'Dach', 'dach'],
    ])
    expect(list[0]!.fields).toEqual([
      { label: 'Länge', before: null, after: '7,40 m' }, { label: 'Stärke', before: null, after: '0,10 m' },
      { label: 'Tragend', before: null, after: 'unbekannt' }, { label: 'Material der Seiten', before: null, after: 'ohne / ohne' },
      { label: 'Anfang', before: null, after: '(5,00; 0,30)' },
      { label: 'Ende', before: null, after: '(5,00; 7,70)' },
    ])
    expect(list[1]!.fields).toContainEqual({ label: 'Breite', before: '1,50 m', after: null })
  })

  it('takes the same id on another kind of part as another part', () => {
    const list = compare((h) => {
      h.geschosse[0].raeume.pop()
      h.aussen.terrassen[0].id = 'kueche'
    })
    expect(list.map((d) => [d.change, d.kind, d.id]).sort()).toEqual([
      ['added', 'Terrasse', 'kueche'],
      ['removed', 'Raum', 'kueche'],
      ['removed', 'Terrasse', 'terrasse'],
    ])
  })

  it('names the new storey of a part', () => {
    const [room] = compare((h) => h.geschosse[1].raeume = [h.geschosse[0].raeume.pop()])
    expect(room).toMatchObject({ id: 'kueche', change: 'moved', storey: 'Dachgeschoss', fields: [{ label: 'Geschoss', before: 'Erdgeschoss', after: 'Dachgeschoss' }] })
  })

  it('reports a renamed storey once, not for every part in it', () => {
    expect(compare((h) => (h.geschosse[0].name = 'EG'))).toMatchObject([{ kind: 'Geschoss', id: 'eg', change: 'changed', fields: [{ label: 'Name' }] }])
  })

  it('keeps a window that becomes a door one part', () => {
    expect(compare((h) => (h.geschosse[0].oeffnungen[1].art = 'tuer'))).toMatchObject([
      { kind: 'Tür', id: 'fenster', change: 'changed', fields: [{ label: 'Art', before: 'Fenster', after: 'Tür' }] },
    ])
  })

  it('compares what a part refers to, not its name', () => {
    const floors = (h: any) => {
      h.bodenaufbauten.push({ id: 'fb2', name: 'Fußboden', schichten: [{ material: 'Estrich', dicke: 0.06 }] })
      h.geschosse[0].raeume[0].bodenaufbau = 'fb'
    }
    const other = build((h) => {
      floors(h)
      h.geschosse[0].raeume[0].bodenaufbau = 'fb2'
    })
    expect(compareHouses(build(floors), other)).toMatchObject([
      { id: 'wohnen', fields: [{ label: 'Bodenaufbau', before: 'Fußboden (fb)', after: 'Fußboden (fb2)' }] },
    ])
    // The stair leads to this storey and stays the same.
    expect(compare((h) => (h.geschosse[1].name = 'Oben'))).toMatchObject([{ kind: 'Geschoss', id: 'dg' }])
  })

  it('names the new storey of a window', () => {
    const list = compare((h) => {
      const window = h.geschosse[0].oeffnungen.pop()
      h.geschosse[1].oeffnungen = [{ ...window, wand: 'dg-s', hoehe: 0.9 }]
    })
    expect(list).toMatchObject([{ id: 'fenster', change: 'changed', storey: 'Dachgeschoss', fields: [{ label: 'Geschoss' }, { label: 'Höhe' }] }])
  })

  it('reports the whole house as moved, not every part', () => {
    expect(compare((h) => (h.lage = { bezugspunkt: [1, 0], drehung: 15, ok_eg_nn: 100.5 }))).toMatchObject([
      { kind: 'Haus', change: 'moved', fields: [{ label: 'Bezugspunkt' }, { label: 'Drehung', before: '0,00°', after: '15,00°' }, { label: 'Fußboden Erdgeschoss über NN', before: '100,00 m', after: '100,50 m' }] },
    ])
  })

  type Row = [string, (h: any) => void, string, string, string, ('moved' | 'changed')?]
  it.each<Row>([
    ['Geschoss', (h) => (h.geschosse[1].hoehe_ok = 3.2), 'Höhe über Erdgeschoss', '3,00 m', '3,20 m'],
    ['Geschoss', (h) => (h.geschosse[0].vollgeschoss = true), 'Vollgeschoss', 'nicht angegeben', 'ja'],
    ['Geschoss', (h) => (h.geschosse[0].deckenstaerke = 0.5), 'Deckenstärke', '0,40 m', '0,50 m'],
    ['Wand', (h) => (h.geschosse[0].waende[0].tragend = 'ja'), 'Tragend', 'unbekannt', 'ja'],
    ['Fenster', (h) => (h.geschosse[0].oeffnungen[1].hoehe = 2), 'Höhe', '2,20 m', '2,00 m'],
    ['Fenster', (h) => (h.geschosse[0].oeffnungen[1].bruestung = 0.1), 'Brüstung', '0,00 m', '0,10 m'],
    ['Raum', (h) => (h.geschosse[0].raeume[0].bodenaufbau = 'fb'), 'Bodenaufbau', 'ohne', 'Fußboden'],
    ['Raum', (h) => (h.geschosse[0].raeume[0].name = 'Salon'), 'Name', 'Wohnen', 'Salon'],
    ['Treppe', (h) => (h.geschosse[0].treppen[0].steigungen = 17), 'Steigungen', '16', '17'],
    ['Treppe', (h) => (h.geschosse[0].treppen[0].breite = 0.9), 'Breite', '1,00 m', '0,90 m'],
    ['Treppe', (h) => (h.geschosse[0].treppen[0].von = [2.5, 6]), 'Unten', '(2,00; 6,00)', '(2,50; 6,00)'],
    ['Treppe', (h) => (h.geschosse[0].treppen[0].bis = [5.5, 6]), 'Oben', '(6,00; 6,00)', '(5,50; 6,00)'],
    ['Treppe', (h) => Object.assign(h.geschosse[0].treppen[0], { von: [2, 5], bis: [6, 5] }), 'Unten', '(2,00; 6,00)', '(2,00; 5,00)', 'moved'],
    ['Dach', (h) => (h.dach.form = 'walmdach'), 'Form', 'Satteldach', 'Walmdach'],
    ['Dach', (h) => (h.dach.neigung = 35), 'Neigung', '30,00°', '35,00°'],
    ['Dach', (h) => (h.dach.firstrichtung = 'y'), 'Firstrichtung', 'x', 'y'],
    ['Dach', (h) => (h.dach.kniestock = 0.8), 'Kniestock', '1,00 m', '0,80 m'],
    ['Dach', (h) => (h.dach.ueberstand = 0.6), 'Überstand', '0,50 m', '0,60 m'],
    ['Dach', (h) => (h.dach.dicke = 0.35), 'Stärke', '0,30 m', '0,35 m'],
    ['Dach', (h) => (h.dach.deckung = 'Ziegel'), 'Deckung', 'ohne', 'Ziegel'],
    ['Bodenaufbau', (h) => (h.bodenaufbauten[0].name = 'Neu'), 'Name', 'Fußboden', 'Neu'],
    ['Bodenaufbau', (h) => (h.bodenaufbauten[0].schichten[0].material = 'Holz'), 'Schichten', 'Estrich 0,06 m', 'Holz 0,06 m'],
    ['Bodenaufbau', (h) => (h.bodenaufbauten[0].schichten[0].rohbau = true), 'Schichten', 'Estrich 0,06 m', 'Estrich 0,06 m (Rohbau)'],
    ['Bodenaufbau', (h) => (h.bodenaufbauten[0].schichten[0].dicke = 0.065), 'Schichten', 'Estrich 0,06 m', 'Estrich 0,065 m'],
    ['Terrasse', (h) => (h.aussen.terrassen[0].hoehe_ok = -0.1), 'Höhe über Erdgeschoss', '-0,05 m', '-0,10 m'],
    ['Terrasse', (h) => (h.aussen.terrassen[0].name = 'Hof'), 'Name', 'Terrasse', 'Hof'],
    ['Außentreppe', (h) => (h.aussen.treppen[0].breite = 1), 'Breite', '1,20 m', '1,00 m'],
    ['Außentreppe', (h) => (h.aussen.treppen[0].steigungen = 3), 'Steigungen', '2', '3'],
    ['Außentreppe', (h) => (h.aussen.treppen[0].hoehe_von = -0.4), 'Höhe unten', '-0,30 m', '-0,40 m'],
    ['Außentreppe', (h) => (h.aussen.treppen[0].hoehe_bis = 0.1), 'Höhe oben', '0,00 m', '0,10 m'],
    ['Außentreppe', (h) => Object.assign(h.aussen.treppen[0], { von: [6, -2], bis: [6, 0] }), 'Oben', '(5,00; 0,00)', '(6,00; 0,00)', 'moved'],
  ])('notices at %s (%#): %3$s', (kind, change, label, before, after, how = 'changed') => {
    const list = compare(change)
    expect(list).toHaveLength(1)
    expect(list[0]).toMatchObject({ kind, change: how })
    expect(list[0]!.fields).toContainEqual({ label, before, after })
  })

  it('names the storey a stair leads to', () => {
    const three = (nach: string) =>
      build((h) => {
        h.geschosse.push({ ...structuredClone(h.geschosse[1]), id: 'sp', name: 'Spitzboden', hoehe_ok: 6, waende: [] })
        h.dach.geschoss = 'sp'
        h.geschosse[0].treppen[0].nach = nach
      })
    expect(compareHouses(three('dg'), three('sp'))).toMatchObject([
      { kind: 'Treppe', fields: [{ label: 'Führt nach', before: 'Dachgeschoss', after: 'Spitzboden' }] },
    ])
  })

  it('shows an added outside stair completely', () => {
    const [stair] = compareHouses(build((h) => (h.aussen.treppen = [])), build())
    expect(stair).toEqual({
      kind: 'Außentreppe', id: 'stufen', name: null, storey: null, change: 'added',
      fields: [
        { label: 'Breite', before: null, after: '1,20 m' }, { label: 'Länge', before: null, after: '2,00 m' },
        { label: 'Steigungen', before: null, after: '2' }, { label: 'Höhe unten', before: null, after: '-0,30 m' },
        { label: 'Höhe oben', before: null, after: '0,00 m' }, { label: 'Unten', before: null, after: '(5,00; -2,00)' },
        { label: 'Oben', before: null, after: '(5,00; 0,00)' },
      ],
    })
  })

  it('shows a removed room completely, with its storey above and not among the fields', () => {
    const [room] = compare((h) => h.geschosse[0].raeume.pop())
    expect(room).toEqual({
      kind: 'Raum', id: 'kueche', name: 'Küche', storey: 'Erdgeschoss', change: 'removed',
      fields: [
        { label: 'Name', before: 'Küche', after: null }, { label: 'Bodenaufbau', before: 'ohne', after: null },
        { label: 'Zählt als Wohnfläche', before: 'voll', after: null }, { label: 'Boden', before: 'ohne', after: null },
        { label: 'Fläche des Umrisses', before: '34,04 m²', after: null }, { label: 'Außenmaße x × y', before: '4,60 × 7,40 m', after: null },
        { label: 'Kleinste Ecke', before: '(5,10; 0,30)', after: null },
      ],
    })
  })
})

describe('dormers, landings and outbuildings', () => {
  const base = (change: (h: any) => void = () => {}) => build((h) => {
    Object.assign(h.geschosse[0].treppen[0], {
      von: [2, 6], bis: [4, 6], steigungen: 8, podeste: [{ umriss: [[4, 4.5], [5, 4.5], [5, 6.5], [4, 6.5]], von: [4, 5], bis: [2, 5], steigungen: 8 }],
    })
    h.dach.gauben = [{ id: 'gaube', seite: 'klein', abstand: 3, breite: 4, zurueck: 0.5, hoehe: 2.3, wandstaerke: 0.2 }]
    h.dach.aufbauten = [{ id: 'kamin', art: 'schornstein', seite: 'gross', abstand: 5, breite: 0.5, zurueck: 2, laenge: 0.5, hoehe: 1 }]
    h.aussen.nebengebaeude = [{
      id: 'garage', name: 'Garage', umriss: [[12, 0], [15, 0], [15, 6], [12, 6]], hoehe_ok: 0, hoehe: 2.5, dachstaerke: 0.2,
      waende: [{ id: 'garage-w', von: [12.1, 0], bis: [12.1, 6], staerke: 0.2 }],
      oeffnungen: [{ id: 'seitentuer', wand: 'garage-w', art: 'tuer', abstand: 1, breite: 0.9, hoehe: 2 }],
      stuetzen: [{ id: 'pfosten', ort: [14.9, 0.1] }],
    }]
    change(h)
  })
  const [stair, dormer, chimney, garage] = [
    (h: any) => h.geschosse[0].treppen[0], (h: any) => h.dach.gauben[0], (h: any) => h.dach.aufbauten[0], (h: any) => h.aussen.nebengebaeude[0],
  ]
  it('finds nothing between equal ones', () => expect(compareHouses(base(), base())).toEqual([]))
  it.each<[string, (h: any) => void, string, string, 'moved' | 'changed', [string, string, string][]]>([
    ['a larger landing', (h) => (stair(h).podeste[0].umriss = [[4, 4.5], [5.2, 4.5], [5.2, 6.5], [4, 6.5]]), 'Treppe', 'treppe', 'moved',
      [['Podeste', '(4,00; 4,50) bis (5,00; 6,50), Lauf (4,00; 5,00) bis (2,00; 5,00)', '(4,00; 4,50) bis (5,20; 6,50), Lauf (4,00; 5,00) bis (2,00; 5,00)']]],
    ['one more step after the landing', (h) => (stair(h).podeste[0].steigungen = 9), 'Treppe', 'treppe', 'changed', [['Steigungen', '8 + 8', '8 + 9']]],
    ['a longer flight after the landing', (h) => (stair(h).podeste[0].bis = [1.5, 5]), 'Treppe', 'treppe', 'changed', [
      ['Länge', '4,00 m', '4,50 m'], ['Oben', '(2,00; 5,00)', '(1,50; 5,00)'],
      ['Podeste', '(4,00; 4,50) bis (5,00; 6,50), Lauf (4,00; 5,00) bis (2,00; 5,00)', '(4,00; 4,50) bis (5,00; 6,50), Lauf (4,00; 5,00) bis (1,50; 5,00)'],
    ]],
    ['a dormer moved', (h) => (dormer(h).abstand = 2), 'Gaube', 'gaube', 'moved', [['Abstand', '3,00 m', '2,00 m']]],
    ['a dormer on the other side', (h) => (dormer(h).seite = 'gross', h.dach.aufbauten[0].seite = 'klein'), 'Gaube', 'gaube', 'moved', [['Dachseite', 'klein', 'groß']]],
    ['a higher dormer', (h) => (dormer(h).hoehe = 2.4), 'Gaube', 'gaube', 'changed', [['Lichte Höhe', '2,30 m', '2,40 m']]],
    ['a chimney moved', (h) => (chimney(h).abstand = 6), 'Dachaufbau', 'kamin', 'moved', [['Abstand', '5,00 m', '6,00 m']]],
    ['a higher chimney', (h) => (chimney(h).hoehe = 1.2), 'Dachaufbau', 'kamin', 'changed', [['Höhe', '1,00 m', '1,20 m']]],
    ['another overhang at one gable', (h) => (h.dach.ueberstand_giebel = [0.5, 0]), 'Dach', 'dach', 'changed', [['Überstand an den Giebeln', '0,50 m / 0,50 m', '0,50 m / 0,00 m']]],
    ['a window with two wings', (h) => (h.geschosse[0].oeffnungen[1].fluegel = 2), 'Fenster', 'fenster', 'changed', [['Flügel', '1', '2']]],
    ['a railing', (h) => (h.geschosse[0].oeffnungen[1].gelaender = true), 'Fenster', 'fenster', 'changed', [['Geländer', 'nein', 'ja']]],
    ['a longer garage', (h) => (garage(h).umriss = [[12, 0], [15, 0], [15, 7], [12, 7]]), 'Nebengebäude', 'garage', 'changed',
      [['Fläche des Umrisses', '18,00 m²', '21,00 m²'], ['Außenmaße x × y', '3,00 × 6,00 m', '3,00 × 7,00 m']]],
    ['a thicker roof of the garage', (h) => (garage(h).dachstaerke = 0.3), 'Nebengebäude', 'garage', 'changed', [['Dachstärke', '0,20 m', '0,30 m']]],
    ['a wider door of the garage', (h) => (garage(h).oeffnungen[0].breite = 1), 'Tür', 'seitentuer', 'changed', [['Breite', '0,90 m', '1,00 m'], ['Mitte', '(12,10; 1,45)', '(12,10; 1,50)']]],
    ['a post moved', (h) => (garage(h).stuetzen[0].ort = [14.5, 0.1]), 'Stütze', 'pfosten', 'moved', [['Mitte', '(14,90; 0,10)', '(14,50; 0,10)']]],
  ])('reports %s', (_, change, kind, id, how, fields) => {
    const found = compareHouses(base(), base(change)).filter((d) => d.id === id || !_.includes('other side'))
    expect(found).toMatchObject([{ kind, id, change: how, fields: fields.map(([label, before, after]) => ({ label, before, after })) }])
    expect(found[0]!.fields).toHaveLength(fields.length)
  })
  it('names removed parts', () => {
    expect(compareHouses(base(), base((h) => Object.assign(h.dach, { gauben: [], aufbauten: [] }))).map((d) => [d.id, d.change])).toEqual([['gaube', 'removed'], ['kamin', 'removed']])
  })
})
