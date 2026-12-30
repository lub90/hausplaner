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
  raw.aussen = { terrassen: [{ id: 'terrasse', name: 'Terrasse', umriss: [[0, -4], [4, -4], [4, 0], [0, 0]], hoehe_ok: -0.05 }], treppen: [] }
  change(raw)
  const result = parseHouse(JSON.stringify(raw))
  if (!result.ok) throw new Error(result.errors.join('\n'))
  return result.value
}
const compare = (change: (house: any) => void) => compareHouses(build(), build(change))

describe('comparison', () => {
  it('finds nothing between equal houses', () => expect(compare(() => {})).toEqual([]))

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

  it('sees a room that keeps its area but changes its shape', () => {
    const [room] = compare((h) => (h.geschosse[0].raeume[0].umriss = [[0.3, 0.3], [5, 0.3], [5, 7.7], [2.3, 7.7], [2.3, 6.7], [1.3, 6.7], [1.3, 7.7], [0.3, 7.7]]))
    expect(room).toMatchObject({ id: 'wohnen', change: 'changed' })
    const [bent] = compare((h) => (h.geschosse[0].raeume[0].umriss = [[0.3, 0.3], [5, 1.3], [5, 7.7], [0.3, 6.7]]))
    expect(bent!.change).toBe('changed')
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
    expect(list[0]!.fields).toContainEqual({ label: 'Länge', before: null, after: '7,40 m' })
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

  it('says that only the form differs when area and size are equal', () => {
    const l = (h: any, points: number[][]) => (h.geschosse[0].raeume[0].umriss = points)
    const corner = [[0.3, 0.3], [5, 0.3], [5, 6.7], [4, 6.7], [4, 7.7], [0.3, 7.7]]
    const mirrored = [[0.3, 0.3], [5, 0.3], [5, 7.7], [1.3, 7.7], [1.3, 6.7], [0.3, 6.7]]
    expect(compareHouses(build((h) => l(h, corner)), build((h) => l(h, mirrored)))).toMatchObject([
      { id: 'wohnen', change: 'changed', fields: [{ label: 'Form', before: '6 Ecken', after: '6 Ecken, anders angeordnet' }] },
    ])
  })

  it('reports the whole house as moved, not every part', () => {
    expect(compare((h) => (h.lage = { bezugspunkt: [1, 0], drehung: 15, ok_eg_nn: 100.5 }))).toMatchObject([
      { kind: 'Haus', change: 'moved', fields: [{ label: 'Bezugspunkt' }, { label: 'Drehung', before: '0,00°', after: '15,00°' }, { label: 'Fußboden Erdgeschoss über NN', before: '100,00 m', after: '100,50 m' }] },
    ])
  })

  it.each<[string, (h: any) => void, string]>([
    ['Geschoss', (h) => (h.geschosse[1].hoehe_ok = 3.2), 'Höhe über Erdgeschoss'],
    ['Treppe', (h) => (h.geschosse[0].treppen[0].steigungen = 17), 'Steigungen'],
    ['Dach', (h) => (h.dach.neigung = 35), 'Neigung'],
    ['Dach', (h) => (h.dach.deckung = 'Ziegel'), 'Deckung'],
    ['Bodenaufbau', (h) => (h.bodenaufbauten[0].schichten[0].material = 'Holz'), 'Schichten'],
    ['Terrasse', (h) => (h.aussen.terrassen[0].hoehe_ok = -0.1), 'Höhe über Erdgeschoss'],
    ['Raum', (h) => (h.geschosse[0].raeume[0].bodenaufbau = 'fb'), 'Bodenaufbau'],
    ['Raum', (h) => (h.geschosse[0].raeume[0].name = 'Salon'), 'Name'],
    ['Wand', (h) => (h.geschosse[0].waende[0].tragend = 'ja'), 'Tragend'],
  ])('notices a change of %s (%#)', (kind, change, label) => {
    const list = compare(change)
    expect(list).toHaveLength(1)
    expect(list[0]).toMatchObject({ kind, change: 'changed' })
    expect(list[0]!.fields.map((f) => f.label)).toContain(label)
  })
})
