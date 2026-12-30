import { describe, expect, it } from 'vitest'
import { compareHouses } from './compare.ts'
import { wallShapes } from './house.ts'
import { floorPieces } from './pieces.ts'
import { contains, signedArea, type Vec2 } from './plane.ts'
import { missingTextures } from './surroundings.ts'
import { testHouse } from './testhouse.ts'
import { parseHouse, parseSurroundings } from './validate.ts'

const materialien = [{ id: 'eiche', name: 'Eiche', farbe: '#b48a5e', muster: 'dielen' }, { id: 'weiss', name: 'Weiß', farbe: '#FFFFFF' }, { id: 'rot', name: 'Rot', farbe: '#aa2211' }]
const sofa = { id: 'sofa', name: 'Sofa', art: 'sofa', ort: [3, 3], breite: 2, tiefe: 0.9, hoehe: 0.8 }
function parse(change: (h: any) => void = () => {}) {
  const raw: any = { ...testHouse(), materialien: structuredClone(materialien) }
  raw.geschosse[0].raeume = [{ id: 'bad', name: 'Bad', umriss: [[0.3, 0.3], [3, 0.3], [3, 3], [0.3, 3]] }, { id: 'flur', name: 'Flur', umriss: [[2, 0.3], [6, 0.3], [6, 3], [2, 3]] }]
  raw.geschosse[0].moebel = [structuredClone(sofa)]
  change(raw)
  return parseHouse(JSON.stringify(raw))
}
function house(change?: (h: any) => void) {
  const result = parse(change)
  if (!result.ok) throw new Error(result.errors.join())
  return result.value
}

describe('format', () => {
  it('fills in what is left out', () => {
    expect(house().materialien[1]).toEqual({ id: 'weiss', name: 'Weiß', farbe: '#FFFFFF', muster: 'glatt' })
    expect(house().geschosse[0]!.moebel[0]).toEqual({ ...sofa, drehung: 0, unterkante: 0 })
    const old: any = testHouse()
    expect(parseHouse(JSON.stringify(old))).toMatchObject({ value: { materialien: [] } })
  })
  it.each<[string, (h: any) => void]>([
    ['wall', (h) => (h.geschosse[0].waende[0].material = 'x')],
    ['left side', (h) => (h.geschosse[0].waende[0].material_links = 'x')],
    ['right side', (h) => (h.geschosse[0].waende[0].material_rechts = 'x')],
    ['storey', (h) => (h.geschosse[0].boden = 'x')],
    ['room', (h) => (h.geschosse[0].raeume[0].boden = 'x')],
    ['roof', (h) => (h.dach.material = 'x')],
    ['furniture', (h) => (h.geschosse[0].moebel[0].material = 'x')],
  ])('refuses an unknown material of a %s', (_, change) => {
    expect(parse(change)).toEqual({ ok: false, errors: [expect.stringMatching(/„x“ gibt es nicht/)] })
    expect(parse((h) => { change(h); h.materialien.push({ id: 'x', name: 'X', farbe: '#000000' }) }).ok).toBe(true)
  })
  it.each<[string, (h: any) => void, RegExp]>([
    ['colour', (h) => (h.materialien[0].farbe = 'rot'), /materialien.*farbe.*#/],
    ['pattern', (h) => (h.materialien[0].muster = 'karo'), /muster/],
    ['size of a board', (h) => (h.materialien[0].masse = [0, 1]), /masse/],
    ['size of furniture', (h) => (h.geschosse[0].moebel[0].breite = 0), /breite/],
    ['furniture below the floor', (h) => (h.geschosse[0].moebel[0].unterkante = -0.1), /unterkante/],
    ['kind of furniture', (h) => (h.geschosse[0].moebel[0].art = 'boot'), /art/],
    ['id used twice by furniture', (h) => (h.geschosse[0].moebel[0].id = 'bad'), /bad/],
    ['id used twice by a material', (h) => (h.materialien[0].id = 'bad'), /bad/],
    ['number of pieces', (h) => (h.geschosse[0].moebel = Array.from({ length: 501 }, (_, i) => ({ ...sofa, id: `m${i}` }))), /moebel/],
    ['number of rooms, which cut the floor', (h) => (h.geschosse[1].raeume = Array.from({ length: 201 }, (_, i) => ({ id: `r${i}`, name: 'R', umriss: [[1, 1], [2, 1], [2, 2]] }))), /raeume/],
    ['number of materials', (h) => (h.materialien = Array.from({ length: 201 }, (_, i) => ({ id: `m${i}`, name: 'M', farbe: '#000000' }))), /materialien/],
  ])('refuses a wrong %s', (_, change, message) => {
    expect(parse(change)).toEqual({ ok: false, errors: expect.arrayContaining([expect.stringMatching(message)]) })
  })
  it('names textures that the surroundings do not have', () => {
    const around = parseSurroundings(JSON.stringify({ format: 1, texturen: [{ id: 'putz', bild: 'a.jpg', breite: 1, hoehe: 1 }] }))
    if (!around.ok) throw new Error()
    const with_ = (textur: string) => house((h) => (h.materialien[0].textur = textur))
    expect(missingTextures(house(), null)).toEqual([])
    expect(missingTextures(with_('putz'), around.value)).toEqual([])
    expect(missingTextures(with_('holz'), around.value)).toEqual([expect.stringMatching(/eiche.*holz/)])
    expect(missingTextures(with_('putz'), null)).toHaveLength(1)
  })
})

describe('comparison', () => {
  const compare = (change: (h: any) => void, base?: (h: any) => void) => compareHouses(house(base), house((h) => { base?.(h); change(h) }))
  it('tells moved furniture from changed, and shows new pieces in full', () => {
    expect(compare((h) => Object.assign(h.geschosse[0].moebel[0], { ort: [4, 3], drehung: 90 }))).toMatchObject([
      { kind: 'Möbel', id: 'sofa', name: 'Sofa', storey: 'Erdgeschoss', change: 'moved', fields: [{ label: 'Mitte', before: '(3,00; 3,00)', after: '(4,00; 3,00)' }, { label: 'Drehung', before: '0,00°', after: '90,00°' }] },
    ])
    expect(compare((h) => Object.assign(h.geschosse[0].moebel[0], { breite: 2.4, material: 'rot' }))).toMatchObject([{ change: 'changed', fields: [{ label: 'Breite', after: '2,40 m' }, { label: 'Material', before: 'ohne', after: 'Rot' }] }])
    const [added] = compare((h) => h.geschosse[0].moebel.push({ ...sofa, id: 'neu', name: 'Neu' }))
    expect(added).toMatchObject({ change: 'added', id: 'neu' })
    expect(added!.fields.map((f) => f.label)).toEqual(['Art', 'Breite', 'Tiefe', 'Höhe', 'Unterkante', 'Mitte', 'Drehung', 'Material'])
    expect(compare((h) => (h.geschosse[0].moebel = []))).toMatchObject([{ change: 'removed', id: 'sofa' }])
  })
  it('takes the same turn in other numbers as the same', () => {
    expect(compare((h) => (h.geschosse[0].moebel[0].drehung = 270), (h) => (h.geschosse[0].moebel[0].drehung ??= -90))).toEqual([])
    expect(compare((h) => (h.geschosse[0].moebel[0].drehung = 90), (h) => (h.geschosse[0].moebel[0].drehung ??= -90))).toHaveLength(1)
  })
  it('shows changed materials and where they are used', () => {
    expect(compare((h) => Object.assign(h.materialien[0], { farbe: '#000000', masse: [2, 0.2], textur: 'holz' }))).toMatchObject([
      { kind: 'Material', id: 'eiche', name: 'Eiche', storey: null, change: 'changed', fields: [{ label: 'Farbe', before: '#b48a5e', after: '#000000' }, { label: 'Muster', before: 'Dielen', after: 'Dielen 2,00 × 0,20 m' }, { label: 'Textur', before: 'ohne', after: 'holz' }] },
    ])
    expect(compare((h) => (h.materialien[1].farbe = '#ffffff'))).toEqual([])
    expect(compare((h) => { h.geschosse[0].boden = 'eiche'; h.geschosse[0].raeume[0].boden = 'weiss'; h.dach.material = 'rot' })).toMatchObject([
      { kind: 'Geschoss', fields: [{ label: 'Boden', before: 'ohne', after: 'Eiche' }] },
      { kind: 'Raum', id: 'bad', fields: [{ label: 'Boden', after: 'Weiß' }] },
      { kind: 'Dach', fields: [{ label: 'Material', after: 'Rot' }] },
    ])
  })
  it('compares the sides of a wall, however it is drawn', () => {
    const sides = (h: any) => Object.assign(h.geschosse[0].waende[0], { material: 'weiss', material_links: 'rot' })
    const turn = (h: any) => {
      const wall = h.geschosse[0].waende[0]
      ;[wall.von, wall.bis] = [wall.bis, wall.von]
      for (const o of h.geschosse[0].oeffnungen) o.abstand = 9.7 - o.abstand - o.breite
    }
    expect(compare((h) => { turn(h); Object.assign(h.geschosse[0].waende[0], { material: undefined, material_links: 'weiss', material_rechts: 'rot' }) }, sides)).toEqual([])
    expect(compare(turn, sides)).toMatchObject([{ kind: 'Wand', change: 'changed', fields: [{ label: 'Material der Seiten' }] }])
    // Turned a little past upright, its sides stay what they are, and a real swap still shows.
    const upright = (h: any) => h.geschosse[0].waende.push({ id: 'w', von: [7, 1], bis: [7, 4], staerke: 0.1, material_links: 'rot', material_rechts: 'weiss' })
    const wall = (h: any) => h.geschosse[0].waende.at(-1)
    for (const x of [6.999, 7.001]) {
      expect(compare((h) => (wall(h).bis = [x, 4]), upright)).toMatchObject([{ id: 'w', change: 'moved', fields: [{ label: 'Ende' }] }])
      expect(compare((h) => Object.assign(wall(h), { bis: [x, 4], material_links: 'weiss', material_rechts: 'rot' }), upright)).toMatchObject([{ change: 'changed', fields: [{ before: 'Rot / Weiß', after: 'Weiß / Rot' }, { label: 'Ende' }] }])
    }
    expect(compare((h) => (h.geschosse[0].waende[0].material_links = 'weiss'), sides)).toMatchObject([{ id: 'eg-s', fields: [{ before: expect.stringMatching(/Rot/), after: 'Weiß / Weiß' }] }])
  })
})

describe('floor by room', () => {
  const area = (p: { outline: Vec2[]; holes: Vec2[][] }) => Math.abs(signedArea(p.outline)) - p.holes.reduce((s, h) => s + Math.abs(signedArea(h)), 0)
  const floor = (change: (h: any) => void) => {
    const h = house(change)
    const [eg] = h.geschosse
    return floorPieces(eg!, eg!.umriss, [], wallShapes(h).filter((w) => w.storey === eg))
  }
  const at = (pieces: ReturnType<typeof floor>, p: Vec2) => pieces.filter((f) => contains(f.outline, p) && !f.holes.some((h) => contains(h, p)))
  it('gives every place one material: that of the room, else that of the storey', () => {
    const pieces = floor((h) => { h.geschosse[0].boden = 'eiche'; h.geschosse[0].raeume[0].boden = 'weiss'; h.geschosse[0].raeume[1].boden = 'rot' })
    expect(pieces.reduce((sum, p) => sum + area(p), 0)).toBeCloseTo(80, 4)
    // Where rooms overlap, the first one counts. The door at x 4.15 to 5.15 and what no room covers have that of the storey.
    for (const [p, material] of [[[1, 1], 'weiss'], [[2.5, 1], 'weiss'], [[5, 1], 'rot'], [[8, 6], 'eiche'], [[4.5, 0.15], 'eiche']] as [Vec2, string][]) {
      expect(at(pieces, p).map((f) => f.material), p.join()).toEqual([material])
    }
  })
  it('has the material of the storey in a doorway, even where a room reaches into it', () => {
    const pieces = floor((h) => { h.geschosse[0].boden = 'eiche'; h.geschosse[0].raeume = [{ id: 'r', name: 'R', umriss: [[0, 0], [9, 0], [9, 5], [0, 5]], boden: 'rot' }] })
    expect([at(pieces, [4.5, 0.15]), at(pieces, [4.5, 2])].map((l) => l.map((p) => p.material))).toEqual([['eiche'], ['rot']])
  })
  it('is not cut at rooms without a material of their own', () => {
    const plain = floor(() => {})
    expect(at(plain, [1, 1])).toEqual(at(plain, [8, 6]))
    expect(at(plain, [1, 1])[0]!.material).toBeUndefined()
  })
})
