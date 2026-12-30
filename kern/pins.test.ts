import { describe, expect, it } from 'vitest'
import type { Location, Point } from './notes.ts'
import { houseToWorld } from './house.ts'
import { floorPart, partOf, pinned, pinTo, spotOf } from './pins.ts'
import type { Vec3 } from './plane.ts'
import { testHouse, testPlot } from './testhouse.ts'
import { parseHouse, parsePlot } from './validate.ts'
import { createWorld, type World } from './walk.ts'

/** The test house with one of every kind of part, turned by 30° on its plot. */
function world(change: (house: any) => void = () => {}): World {
  const raw: any = testHouse()
  raw.lage = { bezugspunkt: [3, -2], drehung: 30, ok_eg_nn: 100 }
  raw.geschosse[0].raeume = [{ id: 'kueche', name: 'Küche', umriss: [[0.3, 0.3], [5, 0.3], [5, 4], [0.3, 4]] }]
  raw.geschosse[0].moebel = [{ id: 'sofa', name: 'Sofa', art: 'sofa', ort: [2, 2], breite: 2, tiefe: 1, hoehe: 0.8, drehung: 90 }]
  raw.geschosse[0].lampen = [
    { id: 'lampe', name: 'Deckenlampe', art: 'decke', ort: [7, 4], lumen: 1000 },
    { id: 'wandlampe', name: 'Wandlampe', art: 'wand', ort: [9.7, 4], lumen: 400, drehung: -90 },
  ]
  raw.dach.gauben = [{ id: 'gaube', seite: 'klein', abstand: 3, breite: 2, zurueck: 0.5, hoehe: 2.3 }]
  raw.dach.aufbauten = [{ id: 'solar', art: 'solar', seite: 'gross', abstand: 2, breite: 3, zurueck: 1, laenge: 2 }]
  raw.aussen = {
    terrassen: [{ id: 'terrasse', name: 'Terrasse', umriss: [[0, -3], [4, -3], [4, 0], [0, 0]], hoehe_ok: -0.1 }],
    treppen: [{ id: 'stufen', von: [4.5, -1.5], bis: [4.5, -0.5], breite: 1, steigungen: 2, hoehe_von: -0.3, hoehe_bis: 0 }],
    nebengebaeude: [{ id: 'carport', name: 'Carport', umriss: [[11, 0], [15, 0], [15, 5], [11, 5]], hoehe_ok: -0.2, hoehe: 2.5, stuetzen: [{ id: 'pfosten', ort: [14.8, 0.2] }] }],
  }
  change(raw)
  const [plot, house] = [parsePlot(JSON.stringify(testPlot())), parseHouse(JSON.stringify(raw))]
  if (!plot.ok || !house.ok) throw new Error(JSON.stringify([plot, house]))
  return createWorld(plot.value, house.value)
}
/** A place in the house as one in the world. */
const at = (w: World, [x, y, z]: Vec3): Vec3 => [...houseToWorld(w.house!.lage, [x, y]), w.house!.lage.ok_eg_nn + z]
const near = (p: Vec3) => p.map((v) => expect.closeTo(v, 2))
const PARTS = ['eg-s', 'fenster', 'tuer', 'treppe', 'sofa', 'lampe', 'wandlampe', 'kueche', 'eg', 'dg', 'dach', 'gaube', 'solar', 'terrasse', 'stufen', 'carport', 'pfosten']

describe('a spot on an element', () => {
  it.each(PARTS.filter((p) => p !== 'eg-s'))('comes back where it was pinned: %s', (part) => {
    const w = world()
    const place = at(w, [3.21, 1.23, 1.7])
    const ort = pinTo(w, part, place)
    expect(ort).toMatchObject({ bauteil: part })
    expect(spotOf(w, ort)).toEqual(near(place))
  })
  it('is measured from the element', () => {
    const w = world()
    const spots: [string, Vec3, Vec3][] = [
      ['eg-s', [2.15, 0.3, 1.4], [2, 0.15, 1.4]],
      // The window starts 7 m along its wall, the wall at 0.15.
      ['fenster', [7.65, 0.15, 1], [0.5, 0, 1]],
      // Turned by 90°: its width runs along y, its back faces -x.
      ['sofa', [1.5, 2.4, 0.8], [0.4, 0.5, 0.8]],
      // Its back faces +x, at the wall.
      ['wandlampe', [9.6, 4.05, 1.8], [-0.05, -0.1, 1.8]],
      ['kueche', [1, 1, 0], [0.7, 0.7, 0]],
      ['treppe', [3, 6.5, 0.8], [1, 0.5, 0.8]],
      ['stufen', [4.5, -1, 0], [0.5, 0, 0.3]],
      ['dg', [5, 3, 2.6], [5, 3, -0.4]],
      ['pfosten', [14.8, 0.2, 1.8], [0, 0, 2]],
      ['gaube', [3.5, 0.5, 4], [0.5, 0, 1]],
      ['terrasse', [1, -2, 1], [1, 1, 1.1]],
      ['carport', [12, 1, 1], [1, 1, 1.2]],
      ['dach', [5, 1, 5], [5, 1, 2]],
    ]
    for (const [part, place, stelle] of spots) expect(pinTo(w, part, at(w, place)), part).toEqual({ bauteil: part, stelle: stelle.map((v) => expect.closeTo(v, 3)) })
  })
  it('is written in millimetres, without a negative zero', () => {
    const w = world()
    const { stelle } = pinTo(w, 'kueche', at(w, [1.23456, 0.29999, 0])) as { stelle: Vec3 }
    expect(stelle.map((v) => Object.is(v, Math.round(v * 1000) / 1000) && !Object.is(v, -0))).toEqual([true, true, true])
  })

  const moved: [string, string, Vec3, (h: any) => void, Vec3][] = [
    ['a wall that is moved', 'eg-s', [2.15, 0.3, 1.4], (h) => h.geschosse[0].waende[0].von[1] = h.geschosse[0].waende[0].bis[1] = 1.15, [2.15, 1.3, 1.4]],
    ['a window that is moved and raised', 'fenster', [7.65, 0.15, 1], (h) => Object.assign(h.geschosse[0].oeffnungen[1], { abstand: 6, bruestung: 0.3 }), [6.65, 0.15, 1.3]],
    ['a lamp that is moved and turned', 'wandlampe', [9.6, 4, 1.8], (h) => Object.assign(h.geschosse[0].lampen[1], { ort: [7, 7.7], drehung: 0 }), [7, 7.6, 1.8]],
    ['furniture that is turned', 'sofa', [1.5, 2, 0.8], (h) => h.geschosse[0].moebel[0].drehung = 0, [2, 2.5, 0.8]],
    ['a terrace that is moved and raised', 'terrasse', [1, -2, 1], (h) => Object.assign(h.aussen.terrassen[0], { umriss: [[1, -3], [5, -3], [5, 0], [1, 0]], hoehe_ok: 0 }), [2, -2, 1.1]],
    ['a carport that is moved and lowered', 'carport', [12, 1, 1], (h) => Object.assign(h.aussen.nebengebaeude[0], { umriss: [[12, 0], [16, 0], [16, 5], [12, 5]], hoehe_ok: -0.3 }), [13, 1, 0.9]],
    ['a roof that is raised', 'dach', [5, 1, 5], (h) => h.geschosse[1].hoehe_ok = 3.2, [5, 1, 5.2]],
    ['a part that moves along the roof', 'solar', [4, 6, 6], (h) => h.dach.aufbauten[0].abstand = 3, [5, 6, 6]],
    ['a part that moves up the roof', 'solar', [4, 6, 6], (h) => h.dach.aufbauten[0].zurueck = 1.5, [4, 5.5, 6 + 0.5 * Math.tan(Math.PI / 6)]],
    ['a storey that is raised', 'dg', [5, 3, 2.6], (h) => h.geschosse[1].hoehe_ok = 3.2, [5, 3, 2.8]],
  ]
  it.each(moved)('goes along with %s', (_, part, before, change, after) => {
    const [w, next] = [world(), world(change)]
    expect(spotOf(next, pinTo(w, part, at(w, before)))).toEqual(near(at(next, after)))
  })
  it('goes along with the whole house', () => {
    const next = world((h) => (h.lage = { bezugspunkt: [0, 5], drehung: 100, ok_eg_nn: 101 }))
    const w = world()
    expect(spotOf(next, pinTo(w, 'kueche', at(w, [1, 1, 1])))).toEqual(near(at(next, [1, 1, 1])))
  })
  it.each([[0.5, 0.4], [0.1, 0.2]])('stays on the face of a wall that becomes %d m thick', (staerke, inside) => {
    const w = world()
    const next = world((h) => (h.geschosse[0].waende[0].staerke = staerke))
    expect(spotOf(next, pinTo(w, 'eg-s', at(w, [2.15, 0.3, 1.4])))).toEqual(near(at(next, [2.15, inside, 1.4])))
    expect(spotOf(next, pinTo(w, 'eg-s', at(w, [2.15, 0, 1.4])))).toEqual(near(at(next, [2.15, 0.15 - staerke / 2, 1.4])))
  })
  it('stays in the reveal of a window, and at the ends and the top of a wall', () => {
    const w = world()
    for (const place of [[7.15, 0.2, 1], [8.65, 0.2, 1], [7.9, 0.2, 2.2], [0, 0.2, 1], [10, 0.2, 1], [3, 0.2, 2.7]] as Vec3[]) expect(spotOf(w, pinTo(w, 'eg-s', at(w, place)))).toEqual(near(at(w, place)))
  })
  it('is nowhere when the element is gone, or the house', () => {
    const w = world()
    expect(spotOf(w, { bauteil: 'fehlt', stelle: [1, 1, 1] })).toBeNull()
    expect(spotOf(w, { bauteil: '__proto__' })).toBeNull()
    const none = createWorld(w.plot, null)
    expect(spotOf(none, { bauteil: 'eg-s' })).toBeNull()
    expect(spotOf(none, { geschoss: 'eg', punkt: [1, 1] })).toBeNull()
    expect(spotOf(w, { geschoss: 'fehlt', punkt: [1, 1] })).toBeNull()
  })
})

describe('a spot in the air', () => {
  it('belongs to the storey around it', () => {
    const w = world()
    expect(pinTo(w, null, at(w, [6, 3, 1.8]))).toEqual({ geschoss: 'eg', punkt: [6, 3], hoehe: 1.8 })
    expect(pinTo(w, null, at(w, [6, 3, 4]))).toEqual({ geschoss: 'dg', punkt: [6, 3], hoehe: 1 })
    expect(spotOf(w, { geschoss: 'dg', punkt: [6, 3], hoehe: 1 })).toEqual(near(at(w, [6, 3, 4])))
  })
  it('counts from the ground outside, also for parts that are not of the house', () => {
    const w = world()
    expect(pinTo(w, null, [-10, -10, 101.7])).toEqual({ punkt: [-10, -10], hoehe: 2 })
    expect(pinTo(w, 'fehlt', [-10, -10, 101.7])).toEqual({ punkt: [-10, -10], hoehe: 2 })
    expect(spotOf(w, { punkt: [-10, -10], hoehe: 2 })).toEqual(near([-10, -10, 101.7]))
    expect(pinTo(createWorld(w.plot, null), null, [0, 0, 100.7])).toEqual({ punkt: [0, 0], hoehe: 1 })
  })
})

describe('points without an exact spot', () => {
  const usual: [Location, Vec3][] = [
    [{ bauteil: 'fenster' }, [7.9, 0.15, 1.1]],
    [{ bauteil: 'tuer' }, [4.65, 0.15, 1.05]],
    [{ bauteil: 'eg-n' }, [5, 7.7, 1.5]],
    [{ bauteil: 'kueche' }, [2.65, 2.15, 1.5]],
    [{ bauteil: 'sofa' }, [2, 2, 0.9]],
    // Below a lamp at the ceiling of 2.7 m, above others.
    [{ bauteil: 'lampe' }, [7, 4, 2.5]],
    [{ bauteil: 'wandlampe' }, [9.64, 4, 2.05]],
    // 1.5 m above its floor, which lies at -0.2 m.
    [{ bauteil: 'carport' }, [13, 2.5, 1.3]],
    // On the roof of the dormer: 3 + 2.3 m, a roof of 0.3 m, and 0.2 m above it.
    [{ bauteil: 'gaube' }, [4, 0.5, 5.8]],
    [{ geschoss: 'eg', punkt: [6, 3] }, [6, 3, 1.5]],
  ]
  it('hang no lower than the floor below a low lamp', () => {
    const w = world((h) => Object.assign(h.geschosse[0].lampen[0], { art: 'pendel', unterkante: 0.05 }))
    expect(spotOf(w, { bauteil: 'lampe' })).toEqual(near(at(w, [7, 4, 0])))
  })
  it.each(usual)('hang where they can be seen: %j', (ort, place) => {
    const w = world()
    expect(spotOf(w, ort)).toEqual(near(at(w, place)))
  })
  it('hang inside whichever way the wall was drawn, and on its face below a low roof', () => {
    const w = world((h) => (h.geschosse[0].waende[0] = { id: 'eg-s', von: [9.85, 0.15], bis: [0.15, 0.15], staerke: 0.3 }))
    expect(spotOf(w, { bauteil: 'eg-s' })).toEqual(near(at(w, [5, 0.3, 1.5])))
    // In its middle the wall is 1 m + 0.15 m · tan 30° high; the note hangs at 70 % of that.
    expect(spotOf(w, { bauteil: 'dg-n' })).toEqual(near(at(w, [5, 7.7, 3 + 0.7 * (1 + 0.15 * Math.tan(Math.PI / 6))])))
  })
  it('hang just above stairs', () => {
    const w = world()
    // Half way up 3 m, and 0.3 m at two steps; at most one step more.
    const above = (id: string, middle: number) => spotOf(w, { bauteil: id })![2] - 100 - middle
    for (const [id, middle] of [['treppe', 1.5], ['stufen', -0.15]] as const) {
      expect(above(id, middle), id).toBeGreaterThanOrEqual(0.29)
      expect(above(id, middle), id).toBeLessThan(0.5)
    }
  })
  it('have a place for every kind of part', () => {
    const w = world()
    for (const bauteil of PARTS) expect(spotOf(w, { bauteil })?.every(Number.isFinite), bauteil).toBe(true)
    // Above everything: the ridge is 3 + 1 + 4 · tan 30° high, plus the rafters.
    expect(spotOf(w, { bauteil: 'dach' })![2] - 100).toBeGreaterThan(6.6)
    expect(spotOf(w, { punkt: [-10, -10] })).toEqual(near([-10, -10, 101.2]))
  })
  it('stay below a low roof', () => {
    const w = world((h) => (h.geschosse[1].raeume = [{ id: 'abseite', name: 'Abseite', umriss: [[0.3, 7], [9.7, 7], [9.7, 7.7], [0.3, 7.7]] }]))
    // 1 m at the outer face plus 0.65 · tan 30° leaves 1.375 m there, 20 cm of it stay free.
    expect(spotOf(w, { bauteil: 'abseite' })![2] - 103).toBeCloseTo(1.175, 2)
  })
})

describe('what an element is', () => {
  it('names kind and name', () => {
    const { house } = world()
    const kinds = Object.fromEntries(PARTS.map((id) => [id, partOf(house!, id)]))
    expect(kinds).toEqual({
      'eg-s': { kind: 'wall', name: null }, fenster: { kind: 'window', name: null }, tuer: { kind: 'door', name: null }, treppe: { kind: 'stair', name: null },
      sofa: { kind: 'furniture', name: 'Sofa' }, lampe: { kind: 'lamp', name: 'Deckenlampe' }, wandlampe: { kind: 'lamp', name: 'Wandlampe' }, kueche: { kind: 'room', name: 'Küche' }, eg: { kind: 'storey', name: 'Erdgeschoss' }, dg: { kind: 'storey', name: 'Dachgeschoss' },
      dach: { kind: 'roof', name: null }, gaube: { kind: 'dormer', name: null }, solar: { kind: 'rooftop', name: null }, terrasse: { kind: 'terrace', name: 'Terrasse' },
      stufen: { kind: 'stair', name: null }, carport: { kind: 'outbuilding', name: 'Carport' }, pfosten: { kind: 'post', name: null },
    })
    expect(partOf(house!, 'fehlt')).toBeNull()
  })
  it('takes the room for its floor, else the storey', () => {
    const { house } = world()
    expect([floorPart(house!, 'eg', [1, 1]), floorPart(house!, 'eg', [8, 6]), floorPart(house!, 'dg', [1, 1])]).toEqual(['kueche', 'eg', 'dg'])
  })
})

it('shows open points with a place that belong to the variant', () => {
  const p = (id: string, change: Partial<Point> = {}): Point => ({
    id, titel: id, status: 'offen', mit: ['x'], prioritaet: 'mittel', regeln: [], varianten: [], ort: { bauteil: 'a' }, angelegt: '2026-01-01', text: '', ...change,
  })
  const all = [p('1'), p('2', { status: 'wartet', varianten: ['a', 'b'] }), p('3', { status: 'geklaert' }), p('4', { status: 'verworfen' }), p('5', { ort: null }), p('6', { varianten: ['b'] })]
  expect(pinned(all, 'a').map((x) => x.id)).toEqual(['1', '2'])
  expect(pinned(all, null).map((x) => x.id)).toEqual(['1'])
})
