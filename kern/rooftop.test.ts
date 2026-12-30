import { describe, expect, it } from 'vitest'
import { bounds } from './plane.ts'
import { roofFaces, roofParts } from './roof.ts'
import { testHouse } from './testhouse.ts'
import { parseHouse } from './validate.ts'

// Test house: 10 × 8 m, 30 degrees, ridge along x, overhang 0.5.
const part = (change: object = {}) => ({ id: 'pv', art: 'solar', seite: 'klein', abstand: 2, breite: 4, zurueck: 1, laenge: 2, ...change })
const parse = (roof: object, change: (house: any) => void = () => {}) => {
  const raw = testHouse()
  Object.assign(raw.dach!, roof)
  change(raw)
  return parseHouse(JSON.stringify(raw))
}
const house = (roof: object) => {
  const result = parse(roof)
  if (!result.ok) throw new Error(result.errors.join())
  return result.value
}
const cos = Math.cos(Math.PI / 6)

describe('parts on the roof', () => {
  it('measures solar panels and windows along the slope', () => {
    const [found] = roofParts(house({ aufbauten: [part()] }))
    expect(bounds(found!.outline)).toEqual({ minX: 2, maxX: 6, minY: 1, maxY: expect.closeTo(1 + 2 * cos) })
  })
  it('counts from the other eaves', () => {
    const [found] = roofParts(house({ aufbauten: [part({ seite: 'gross', art: 'dachfenster' })] }))
    expect(bounds(found!.outline)).toEqual({ minX: 2, maxX: 6, minY: expect.closeTo(7 - 2 * cos), maxY: 7 })
  })
  it('measures chimneys level', () => {
    const [found] = roofParts(house({ aufbauten: [part({ art: 'schornstein', breite: 0.5, laenge: 0.5 })] }))
    expect(bounds(found!.outline)).toEqual({ minX: 2, maxX: 2.5, minY: 1, maxY: 1.5 })
  })
  it('turns with the ridge', () => {
    const [found] = roofParts(house({ firstrichtung: 'y', aufbauten: [part()] }))
    expect(bounds(found!.outline)).toEqual({ minX: 1, maxX: expect.closeTo(1 + 2 * cos), minY: 2, maxY: 6 })
  })

  it('carries kind and height', () => {
    const found = roofParts(house({ aufbauten: [
      part({ id: 'a', art: 'schornstein', abstand: 0, breite: 0.5, laenge: 0.5 }), part({ id: 'b', art: 'schornstein', abstand: 1, breite: 0.5, laenge: 0.5, hoehe: 1.5 }), part({ id: 'c' }),
    ] }))
    expect(found.map((p) => [p.kind, p.height])).toEqual([['schornstein', 0.8], ['schornstein', 1.5], ['solar', 0.8]])
  })
  it('counts from the corner of the storey, not from 0', () => {
    const moved = parse({ aufbauten: [part()] }, (h) => {
      const shift = (p: number[]) => [p[0]! + 3, p[1]! - 2]
      for (const storey of h.geschosse) {
        storey.umriss = storey.umriss.map(shift)
        for (const w of storey.waende) Object.assign(w, { von: shift(w.von), bis: shift(w.bis) })
      }
    })
    if (!moved.ok) throw new Error(moved.errors.join())
    expect(bounds(roofParts(moved.value)[0]!.outline)).toMatchObject({ minX: 5, maxX: 9, minY: -1 })
  })

  const full = 4.49 / cos
  const dormer = { id: 'g', seite: 'klein', abstand: 5, breite: 2, zurueck: 0.5, hoehe: 2.3 }
  it.each<[string, object, RegExp]>([
    ['beyond the ridge', { aufbauten: [part({ zurueck: 0, laenge: 4 / cos })] }, /„pv“.*First/],
    ['beyond the eaves', { aufbauten: [part({ zurueck: -0.5 })] }, /„pv“.*Traufe/],
    ['beside the roof', { aufbauten: [part({ abstand: 6.01 })] }, /„pv“.*seitlich/],
    ['on each other', { aufbauten: [part(), part({ id: 'b', art: 'dachfenster', abstand: 5 })] }, /„pv“ und „b“/],
    ['on a dormer', {
      aufbauten: [part()], gauben: [{ id: 'g', seite: 'klein', abstand: 5, breite: 2, zurueck: 0.5, hoehe: 2.3 }],
    }, /„pv“ und „g“/],
    ['beside a turned roof', { firstrichtung: 'y', aufbauten: [part({ abstand: 4.01 })] }, /„pv“.*seitlich/],
    ['beyond a turned ridge', { firstrichtung: 'y', aufbauten: [part({ zurueck: 0, laenge: 5 / cos })] }, /„pv“.*First/],
    ['on a dormer of the other side', { aufbauten: [part({ seite: 'gross' })], gauben: [{ ...dormer, seite: 'gross' }] }, /„pv“ und „g“/],
    ['on a flat roof', { form: 'flachdach', aufbauten: [part()] }, /Satteldach/],
    ['with an id used elsewhere', { aufbauten: [part({ id: 'eg-s' })] }, /„eg-s“ kommt mehrfach/],
    ['in large numbers', { aufbauten: Array.from({ length: 51 }, (_, i) => part({ id: `p${i}` })) }, /aufbauten/],
  ])('refuses parts %s', (_, roof, message) => {
    const result = parse(roof)
    expect(result.ok ? '' : result.errors.join('\n')).toMatch(message)
  })
  it.each<[string, object]>([
    ['from the overhang almost to the ridge', { aufbauten: [part({ zurueck: -0.49, laenge: full - 0.02 })] }],
    ['side by side', { aufbauten: [part(), part({ id: 'b', abstand: 6 })] }],
    ['above each other', { aufbauten: [part(), part({ id: 'b', zurueck: 1 + 2 * cos, laenge: 1 })] }],
    ['up to the side', { aufbauten: [part({ abstand: 6 })] }],
    ['up to the side and close to the ridge of a turned roof', { firstrichtung: 'y', aufbauten: [part({ abstand: 4, zurueck: 0, laenge: 4.99 / cos })] }],
    ['in front of a dormer', { aufbauten: [part({ zurueck: -0.4, laenge: 0.8 })], gauben: [dormer] }],
    ['opposite a dormer', { aufbauten: [part({ seite: 'gross' })], gauben: [dormer] }],
    ['on both sides', { aufbauten: [part(), part({ id: 'b', seite: 'gross' })] }],
  ])('accepts parts %s', (_, roof) => expect(parse(roof)).toMatchObject({ ok: true }))
})

describe('overhang at the gables', () => {
  const box = (roof: object) => bounds(roofFaces(house(roof)).flat())
  it('equals the one at the eaves unless given', () => expect(box({})).toEqual({ minX: -0.5, maxX: 10.5, minY: -0.5, maxY: 8.5 }))
  it('can be smaller', () => expect(box({ ueberstand_giebel: 0 })).toEqual({ minX: 0, maxX: 10, minY: -0.5, maxY: 8.5 }))
  it('follows the ridge', () =>
    expect(box({ ueberstand_giebel: 0.1, firstrichtung: 'y' })).toEqual({ minX: -0.5, maxX: 10.5, minY: -0.1, maxY: 8.1 }))
  it('can differ, small coordinate first', () => {
    expect(box({ ueberstand_giebel: [0.3, 0] })).toEqual({ minX: -0.3, maxX: 10, minY: -0.5, maxY: 8.5 })
    expect(box({ ueberstand_giebel: [0.3, 0], firstrichtung: 'y' })).toEqual({ minX: -0.5, maxX: 10.5, minY: -0.3, maxY: 8 })
  })
  it.each([10.1, -0.1, [0, 10.1], [-0.1, 0], [0.1], [0, 0, 0]].map((v) => [JSON.stringify(v), v] as const))('refuses %s', (_, ueberstand_giebel) =>
    expect(parse({ ueberstand_giebel }).ok).toBe(false))
  it.each(['walmdach', 'flachdach'])('is refused for a %s', (form) => {
    const result = parse({ form, ueberstand_giebel: 0.1 })
    expect(result.ok ? '' : result.errors.join()).toMatch(/Giebel/)
  })
})

describe('windows', () => {
  const window = (change: object) => parse({}, (h) => Object.assign(h.geschosse[0].oeffnungen[1], change))
  it('takes a railing and several wings', () => {
    const result = window({ gelaender: true, fluegel: 2 })
    expect(result.ok && result.value.geschosse[0]!.oeffnungen).toMatchObject([{ gelaender: false, fluegel: 1 }, { gelaender: true, fluegel: 2 }])
  })
  it.each([0, 1.5, 11])('refuses %s wings', (fluegel) => expect(window({ fluegel }).ok).toBe(false))
})
