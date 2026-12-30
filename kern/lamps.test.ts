import { describe, expect, it } from 'vitest'
import { compareHouses } from './compare.ts'
import { hints } from './hints.ts'
import { lampNotes, lampsOf } from './lamps.ts'
import { LAMPS } from './schema.ts'
import { testHouse, testPlot } from './testhouse.ts'
import { parseHouse, parseModel, parsePlot } from './validate.ts'
import { hasPlace, visit } from './visit.ts'
import { createWorld } from './walk.ts'

// Test house: 10 × 8 m, walls 0.3 m, ceiling of the ground floor at 2.7 m, stair from (2, 6) to (6, 6), 1 m wide.
// Attic: ridge along x at y = 4, 30°, knee wall 1 m.
const lamp = (change: object = {}) => ({ id: 'l', name: 'Lampe', art: 'decke', ort: [7, 3], lumen: 1000, ...change })
const room = (id: string, [x0, y0]: number[], [x1, y1]: number[]) => ({ id, name: `Raum ${id}`, umriss: [[x0, y0], [x1, y0], [x1, y1], [x0, y1]] })
type Raw = any
const raw = (change: (h: Raw) => void) => {
  const h: Raw = testHouse()
  change(h)
  return JSON.stringify(h)
}
function build(change: (h: Raw) => void) {
  const result = parseHouse(raw(change))
  if (!result.ok) throw new Error(result.errors.join('\n'))
  return result.value
}
const ground = (...lampen: object[]) => (h: Raw) => (h.geschosse[0].lampen = lampen)
const attic = (...lampen: object[]) => (h: Raw) => (h.geschosse[1].lampen = lampen)
const placed = (change: object = {}) => lampsOf(build(ground(lamp(change))))[0]!

describe('format', () => {
  it('fills in what is left out, and needs no lamps', () => {
    expect(build(() => {}).geschosse[0]!.lampen).toEqual([])
    expect(build(ground(lamp())).geschosse[0]!.lampen).toEqual([{ ...lamp(), kelvin: 3000, drehung: 0 }])
  })
  it.each([
    ['kind', { art: 'kerze' }, /art/], ['no light', { lumen: 0 }, /lumen/], ['too much light', { lumen: 100_001 }, /lumen/], ['light missing', { lumen: undefined }, /lumen/],
    ['colour of light too low', { kelvin: 999 }, /kelvin/], ['colour of light too high', { kelvin: 10_001 }, /kelvin/],
    ['below the floor', { unterkante: -0.1 }, /unterkante/], ['no width', { breite: 0.009 }, /breite/], ['no height', { hoehe: 0 }, /hoehe/], ['too wide', { breite: 20.1 }, /breite/], ['too high', { hoehe: 20.1 }, /hoehe/],
    ['more than a turn', { drehung: 361 }, /drehung/], ['no place', { ort: undefined }, /ort/], ['half a place', { ort: [1] }, /ort/], ['unknown field', { watt: 5 }, /watt/],
    ['id of another part', { id: 'treppe' }, /treppe/],
  ])('refuses %s', (_, change, message) => {
    const result = parseHouse(raw(ground(lamp(change))))
    expect(result.ok ? '' : result.errors.join()).toMatch(message)
  })
  it.each([{ kelvin: 1000 }, { kelvin: 10_000 }, { lumen: 100_000 }, { unterkante: 0 }, { breite: 0.01, hoehe: 0.01 }, { breite: 20, hoehe: 20 }, { drehung: -360 }])('takes %j', (change) => {
    expect(placed(change).lamp).toMatchObject(change)
  })
  it('refuses the same id twice', () => {
    const result = parseHouse(raw(ground(lamp(), lamp())))
    expect(result.ok ? '' : result.errors.join()).toMatch(/„l“/)
  })
  it('allows 200 lamps in a storey', () => {
    const many = (n: number) => parseHouse(raw(ground(...Array.from({ length: n }, (_, i) => lamp({ id: `l${i}` }))))).ok
    expect([many(200), many(201)]).toEqual([true, false])
  })
  it('drops the lamps of a neighbour', () => {
    const model = parseModel(raw(ground(lamp())))
    expect(model.ok && model.value.geschosse.map((g) => g.lampen)).toEqual([[], []])
  })
})

describe('height', () => {
  it.each([['decke', 2.6, 2.7], ['spot', 2.68, 2.7], ['pendel', 1.85, 2.1], ['wand', 1.7, 1.95], ['stehlampe', 0, 1.6], ['tischlampe', 0.75, 1.2]])('of %s is the usual one', (art, bottom, top) => {
    expect(placed({ art })).toMatchObject({ bottom: expect.closeTo(bottom, 9), top: expect.closeTo(top, 9) })
  })
  it.each(LAMPS)('of %s is the one given, with the exact size', (art) => {
    const found = placed({ art, unterkante: 1.2, breite: 0.3, hoehe: 0.5 })
    expect(found).toMatchObject({ bottom: 1.2, top: 1.7 })
    const body = found.parts.filter((p) => !p.rod)
    expect([Math.min(...body.map((p) => p.bottom)), Math.max(...body.map((p) => p.top)), Math.max(...body.map((p) => p.width))]).toEqual([expect.closeTo(1.2, 9), expect.closeTo(1.7, 9), 0.3])
    expect(body.some((p) => p.shines)).toBe(true)
    for (const p of found.parts) expect(p.top).toBeGreaterThan(p.bottom)
  })
  it('follows ceiling and slope, whose rod closes the gap', () => {
    const [low] = lampsOf(build((h) => { ground(lamp())(h); h.geschosse[1].hoehe_ok = 2.8 }))
    expect(low!.top).toBeCloseTo(2.5, 9)
    // At y = 2 the slope is 1 + 2 · tan 30° above the floor, lower by 0.2 · tan 30° at the edge of the lamp.
    const [sloped] = lampsOf(build(attic(lamp({ ort: [5, 2] }))))
    const slope = (y: number) => 1 + y * Math.tan(Math.PI / 6)
    expect(sloped!.top).toBeCloseTo(slope(1.8), 6)
    expect(sloped!.parts.find((p) => p.rod)).toMatchObject({ bottom: expect.closeTo(slope(1.8), 6), top: expect.closeTo(slope(2), 6) })
    // Nothing hangs below the floor under a low slope.
    expect(lampsOf(build(attic(lamp({ art: 'pendel', ort: [5, 0.5], hoehe: 0.9 }))))[0]!.bottom).toBe(0)
  })
  it('needs a rod only below the ceiling', () => {
    expect(placed().parts.some((p) => p.rod)).toBe(false)
    expect(placed({ art: 'pendel' }).parts.find((p) => p.rod)).toMatchObject({ bottom: expect.closeTo(2.1, 9), top: expect.closeTo(2.7, 9) })
    expect(placed({ art: 'stehlampe' }).parts.some((p) => p.rod)).toBe(false)
  })
})

it('stands in front of its wall, turned like furniture', () => {
  // The back of a wall lamp faces +y at 0, so its middle lies half a depth towards -y.
  expect(placed({ art: 'wand', ort: [7, 7.7] }).at).toEqual([expect.closeTo(7, 9), expect.closeTo(7.64, 9)])
  expect(placed({ art: 'wand', ort: [9.7, 3], drehung: -90 }).at).toEqual([expect.closeTo(9.64, 9), expect.closeTo(3, 9)])
  expect(placed({ art: 'decke', drehung: 45 }).at).toEqual([7, 3])
  // Turned by 30°: half a depth of 0.06 m towards (sin 30°, -cos 30°), front left corner first.
  const slanted = placed({ art: 'wand', ort: [5, 4], drehung: 30, breite: 0.4 })
  expect(slanted.at).toEqual([expect.closeTo(5.03, 6), expect.closeTo(3.94804, 5)])
  expect(slanted.outline[0]).toEqual([expect.closeTo(4.88679, 5), expect.closeTo(3.79608, 5)])
})

describe('rooms without a lamp', () => {
  const rooms = (...raeume: object[]) => (h: Raw) => (h.geschosse[0].raeume = raeume)
  const [west, east] = [room('west', [0.3, 0.3], [4.3, 5.3]), room('ost', [4.5, 0.3], [9.7, 5.3])]
  it('get one in the middle, with 150 lumens for each square metre', () => {
    const house = build(rooms(west))
    expect(lampsOf(house)).toEqual([expect.objectContaining({ room: 'west', lamp: expect.objectContaining({ art: 'decke', lumen: 3000, kelvin: 3000 }) })])
    const [found] = lampsOf(house)
    // Anywhere along the middle of the longer direction.
    expect(found!.at[0]).toBeCloseTo(2.3, 1)
    expect(found!.top).toBeCloseTo(2.7, 9)
    expect(lampNotes(house)).toEqual([expect.stringContaining('Raum west')])
  })
  it('get the same whichever way round they are drawn', () => {
    expect(lampsOf(build(rooms({ ...west, umriss: west.umriss.toReversed() })))[0]!.lamp.lumen).toBe(3000)
  })
  it('are named together, and a lamp outside of them does not help', () => {
    const house = build((h) => { rooms(west)(h); h.geschosse[1].raeume = [room('oben', [0.3, 0.3], [9.7, 7.7])]; ground(lamp())(h) })
    expect(lampNotes(house)).toEqual([expect.stringContaining('Raum west, Raum oben.')])
    expect(lampsOf(house).map((l) => l.room)).toEqual([undefined, 'west', 'oben'])
  })
  it('get none when they have one, also on the wall', () => {
    const house = (...lampen: object[]) => build((h) => { rooms(west, east)(h); ground(...lampen)(h) })
    const assumed = (h: ReturnType<typeof house>) => lampsOf(h).flatMap((l) => l.room ?? [])
    expect(assumed(house())).toEqual(['west', 'ost'])
    expect(assumed(house(lamp()))).toEqual(['west'])
    expect(assumed(house(lamp(), lamp({ id: 'w', art: 'wand', ort: [0.3, 2], drehung: 90 })))).toEqual([])
    expect(lampNotes(house(lamp(), lamp({ id: 'w', art: 'wand', ort: [0.3, 2], drehung: 90 })))).toEqual([])
    // Lamps count only on their own storey.
    expect(lampsOf(build((h) => { rooms(east)(h); attic(lamp())(h) })).flatMap((l) => l.room ?? [])).toEqual(['ost'])
  })
  it('get it neither below nor above the opening of a stair', () => {
    // The stair takes y 5.5 to 6.5; the wider strip beside it is the one up to 7.7, whose middle is 7.1.
    const hall = room('diele', [1.5, 4.5], [6.5, 7.7])
    for (const level of [0, 1]) {
      const [found] = lampsOf(build((h) => (h.geschosse[level].raeume = [hall])))
      expect(Math.abs(found!.at[1] - 7.1)).toBeLessThan(0.06)
    }
  })
  it('get it beside a wall that crosses them', () => {
    const [found] = lampsOf(build((h) => { rooms(west)(h); h.geschosse[0].waende.push({ id: 'quer', von: [0.3, 2.8], bis: [4.3, 2.8], staerke: 0.2 }) }))
    expect(Math.abs(found!.at[1] - 2.8)).toBeGreaterThan(0.5)
  })
  it('get one even where nothing is free', () => {
    const [found] = lampsOf(build(rooms(room('schacht', [2.5, 5.6], [5.5, 6.4]))))
    expect(found!.at).toEqual([expect.closeTo(4, 6), expect.closeTo(6, 6)])
  })
  it('are not looked for in a storey without rooms', () => expect(lampsOf(build(() => {}))).toEqual([]))
})

it('are found from the front', () => {
  const [plot, house] = [parsePlot(JSON.stringify(testPlot())), build(ground(lamp({ art: 'wand', ort: [9.7, 3], drehung: -90 }), lamp({ id: 'm' })))]
  if (!plot.ok) throw new Error('test data')
  const world = createWorld(plot.value, house)
  const pose = visit(world, { bauteil: 'l' })!
  expect([pose.x, pose.y]).toEqual([expect.closeTo(8.14, 1), expect.closeTo(3, 6)])
  expect([visit(world, { bauteil: 'm' }), hasPlace(house, { bauteil: 'm' }), hasPlace(house, { bauteil: 'n' })]).toEqual([expect.anything(), true, false])
  // They block no way.
  expect(world.blocked({ x: 7, y: 3, feet: 100 })).toBe(false)
})

describe('hints', () => {
  const plot = parsePlot(JSON.stringify(testPlot()))
  if (!plot.ok) throw new Error('test data')
  const about = (change: (h: Raw) => void) => hints(createWorld(plot.value, build(change))).filter((h) => h.includes('Lampe'))
  it('are silent about lamps that hang well, also right at a wall', () => {
    expect(about(ground(...LAMPS.map((art, i) => (art === 'wand' ? lamp({ id: `l${i}`, art, ort: [7, 7.7] }) : lamp({ id: `l${i}`, art, ort: [3 + i, 3] })))))).toEqual([])
    expect(about(attic(lamp({ ort: [5, 2] }), lamp({ id: 'm', ort: [5, 4] })))).toEqual([])
  })
  it('name a lamp in a wall or outside', () => {
    expect(about(ground(lamp({ ort: [9.8, 3] })))).toEqual([expect.stringMatching(/„l“.*Wand „eg-o“/)])
    expect(about(ground(lamp({ ort: [12, 3] })))).toEqual([expect.stringMatching(/„l“.*Geschoss/)])
    // Partly outside.
    expect(about(ground(lamp({ ort: [9.95, 3] })))).toEqual([expect.stringMatching(/Wand/), expect.stringMatching(/Geschoss/)])
  })
  it('name a lamp in the ceiling or the roof', () => {
    expect(about(ground(lamp({ unterkante: 2.65 })))).toEqual([expect.stringMatching(/„l“.*2,70 m/)])
    expect(about(attic(lamp({ art: 'stehlampe', ort: [5, 0.6] })))).toEqual([expect.stringMatching(/„l“.*Dach/)])
  })
  it('allow 2 cm, for lamps placed by eye', () => {
    // The wall begins at x = 9.7; half a lamp is 0.2 m.
    expect(about(ground(lamp({ ort: [9.51, 3] })))).toEqual([])
    expect(about(ground(lamp({ ort: [9.53, 3] })))).toHaveLength(1)
    // Small ones are not lost in that.
    expect(about(ground(lamp({ ort: [9.85, 3], breite: 0.01 })))).toHaveLength(1)
  })
  it('know no ceiling above the top storey without a roof', () => {
    const tall = lamp({ art: 'stehlampe', hoehe: 2.8 })
    expect(about((h) => { attic(tall)(h); h.dach = null })).toEqual([])
    expect(about((h) => { ground(tall)(h); h.dach = null })).toHaveLength(1)
  })
  it('name a ceiling lamp below the opening of a stair, but no lamp that stands there', () => {
    expect(about(ground(lamp({ ort: [4, 6] })))).toEqual([expect.stringMatching(/„l“.*„treppe“/)])
    expect(about(ground(lamp({ ort: [4, 6], art: 'tischlampe' })))).toEqual([])
  })
})

it('are compared with everything that belongs to them', () => {
  const compare = (after: object[], before: object[] = [lamp()]) => compareHouses(build(ground(...before)), build(ground(...after)))
  expect(compare([lamp({ ort: [7, 4], drehung: 90 })])).toMatchObject([{ kind: 'Lampe', id: 'l', name: 'Lampe', storey: 'Erdgeschoss', change: 'moved', fields: [{ label: 'Mitte' }, { label: 'Drehung', before: '0,00°', after: '90,00°' }] }])
  expect(compare([lamp({ drehung: 90 })])).toMatchObject([{ change: 'moved', fields: [{ label: 'Drehung' }] }])
  expect(compare([lamp({ breite: 0.6 })])).toMatchObject([{ change: 'changed', fields: [{ label: 'Breite', before: '0,40 m', after: '0,60 m' }] }])
  expect(compare([lamp({ art: 'wand', unterkante: 1.5 })], [lamp({ art: 'wand' })])).toMatchObject([{ change: 'changed', fields: [{ label: 'Unterkante', before: 'übliche Höhe', after: '1,50 m' }] }])
  expect(compare([lamp({ lumen: 800, kelvin: 4000, art: 'pendel', unterkante: 1.5 })])).toMatchObject([{ change: 'changed', fields: [
    { label: 'Art', before: 'Deckenlampe', after: 'Pendelleuchte' }, { label: 'Helligkeit', before: '1000 lm', after: '800 lm' }, { label: 'Lichtfarbe', before: '3000 K', after: '4000 K' },
    { label: 'Höhe', before: '0,10 m', after: '0,25 m' }, { label: 'Unterkante', before: 'an der Decke', after: '1,50 m' },
  ] }])
  expect(compare([])).toMatchObject([{ change: 'removed', id: 'l' }])
  expect(compare([lamp()], [])).toMatchObject([{ change: 'added', id: 'l' }])
  // Assumed lamps are not part of the project.
  const dark = compareHouses(build(() => {}), build((h) => (h.geschosse[0].raeume = [room('west', [0.3, 0.3], [4.3, 5.3])])))
  expect(dark.map((d) => d.kind)).toEqual(['Raum'])
  // The usual size, written out, is no change.
  expect(compare([lamp({ breite: 0.4, hoehe: 0.1, kelvin: 3000 })])).toEqual([])
})
