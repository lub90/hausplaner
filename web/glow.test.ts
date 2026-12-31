import * as THREE from 'three'
import { describe, expect, it } from 'vitest'
import { placeLamp } from '../kern/lamps.ts'
import type { Lamp } from '../kern/schema.ts'
import { testHouse } from '../kern/testhouse.ts'
import { parseHouse } from '../kern/validate.ts'
import { glowOf, lampColour, luminance, moved, spotOn, surface, type Glow } from './glow.ts'

const parsed = parseHouse(JSON.stringify(testHouse()))
if (!parsed.ok) throw new Error('test data')
const house = parsed.value
const storey = house.geschosse[0]!
const lamp = (art: Lamp['art'], change: Partial<Lamp> = {}): Lamp => ({ id: 'l', name: 'L', art, ort: [2, 3], lumen: 1000, kelvin: 3000, drehung: 0, ...change })
const glow = (art: Lamp['art'], change: Partial<Lamp> = {}) => glowOf(placeLamp(house, storey, lamp(art, change)))
const brightness = ([r, g, b]: readonly number[]) => 0.2126 * r! + 0.7152 * g! + 0.0722 * b!
/** Points and directions spread over a lamp. */
const spots = (g: Glow, n = 40) =>
  Array.from({ length: n * n }, (_, i) => {
    const [p, d] = [new THREE.Vector3(), new THREE.Vector3()]
    spotOn(g, ((i % n) + 0.5) / n, (Math.floor(i / n) + 0.5) / n, p, d)
    return { p, d }
  })

describe('colour of a lamp', () => {
  it('never changes how bright it is', () => {
    for (const kelvin of [1000, 1667, 2700, 3000, 4000, 6500, 10_000]) {
      const colour = lampColour(kelvin)
      expect(brightness(colour)).toBeCloseTo(1, 6)
      expect(colour.every((v) => Number.isFinite(v) && v >= 0)).toBe(true)
    }
  })
  it('is white at 6500 K, warm below and cold above', () => {
    for (const v of lampColour(6500)) expect(v).toBeCloseTo(1, 1)
    const ratio = [1000, 2000, 3000, 4000, 6500, 10_000].map((k) => lampColour(k)[0] / Math.max(1e-6, lampColour(k)[2]))
    expect([...ratio].sort((a, b) => b - a)).toEqual(ratio)
  })
  it('is the square root of the black body, for an eye half adapted', () => {
    // 3000 K has the chromaticity x 0.4369, y 0.4041; as linear sRGB, green 1.
    const [x, y] = [0.4369, 0.4041]
    const [X, Z] = [x / y, (1 - x - y) / y]
    const [r, g, b] = [3.2406 * X - 1.5372 - 0.4986 * Z, -0.9689 * X + 1.8758 + 0.0415 * Z, 0.0557 * X - 0.204 + 1.057 * Z]
    const [red, green, blue] = lampColour(3000)
    expect(red / green).toBeCloseTo(Math.sqrt(r / g), 2)
    expect(blue / green).toBeCloseTo(Math.sqrt(b / g), 2)
  })
})

describe('shining body', () => {
  it('has the size and place of the shining part, not of foot and rod', () => {
    // A floor lamp of 1.6 m shines in its upper fifth.
    expect(glow('stehlampe')).toMatchObject({ width: 0.4, depth: 0.4, height: expect.closeTo(0.32, 9), round: true, at: [2, expect.closeTo(storey.hoehe_ok + 1.44, 9), -3] })
  })
  it('leaves out faces that sit at ceiling or wall', () => {
    const disc = Math.PI * 0.2 * 0.2
    expect(surface(glow('decke'))).toBeCloseTo(disc + Math.PI * 0.4 * 0.1, 9)
    expect(surface(glow('spot'))).toBeCloseTo(Math.PI * 0.05 * 0.05, 9)
    expect(surface(glow('pendel'))).toBeCloseTo(2 * disc + Math.PI * 0.4 * 0.25, 9)
    // Front, two sides, top and bottom of 0.2 × 0.12 × 0.25.
    expect(surface(glow('wand'))).toBeCloseTo(0.05 + 2 * 0.03 + 2 * 0.024, 9)
  })
  it('is as bright as its lumens spread over it', () => {
    // 1 klm over a disc of 5 cm radius.
    expect(luminance(glow('spot'))).toBeCloseTo(1 / (Math.PI * 0.05 * 0.05) / Math.PI, 6)
    expect(luminance(glow('spot', { lumen: 500 }))).toBeCloseTo(luminance(glow('spot')) / 2, 9)
  })
  it('is met evenly by the points spread over it', () => {
    const g = glow('decke')
    const all = spots(g)
    const below = all.filter(({ d }) => d.y < -0.9)
    expect(below.length / all.length).toBeCloseTo((Math.PI * 0.04) / surface(g), 1)
    // Half of a disc's surface lies within 0.707 of its radius.
    expect(below.filter(({ p }) => Math.hypot(p.x - 2, p.z + 3) < 0.2 * Math.SQRT1_2).length / below.length).toBeCloseTo(0.5, 1)
    for (const { p, d } of all) {
      expect(d.length()).toBeCloseTo(1, 6)
      expect(d.y).toBeLessThan(0.01)
      expect(Math.hypot(p.x - 2, p.z + 3)).toBeLessThan(0.2001)
      expect(Math.abs(p.y - g.at[1])).toBeLessThan(0.0501)
    }
  })
  it.each(['wand', 'pendel', 'tischlampe'] as const)('gives light from all open faces alike: %s', (art) => {
    const g = glow(art)
    const all = spots(g, 80).map(({ p, d }) => ({ x: p.x - g.at[0], y: p.y - g.at[1], z: p.z - g.at[2], d }))
    const [w, h, t] = [g.width / 2, g.height / 2, g.depth / 2]
    const name = ({ d }: (typeof all)[number]) => (Math.abs(d.y) > 0.9 ? (d.y > 0 ? 'above' : 'below') : art !== 'wand' ? 'around' : d.z > 0.9 ? 'front' : d.x > 0 ? 'right' : 'left')
    const faces = Map.groupBy(all, name)
    const lid = art === 'wand' ? 4 * w * t : Math.PI * w * w
    const areas: Record<string, number> = art === 'wand'
      ? { above: lid, below: lid, front: 4 * w * h, left: 4 * t * h, right: 4 * t * h } : { above: lid, below: lid, around: 4 * Math.PI * w * h }
    expect([...faces.keys()].sort()).toEqual(Object.keys(areas).sort())
    for (const [face, points] of faces) {
      expect(points.length / all.length, face).toBeCloseTo(areas[face]! / surface(g), 1)
      const reach = (axis: 'x' | 'y' | 'z') => [Math.min(...points.map((p) => p[axis])), Math.max(...points.map((p) => p[axis]))]
      const spread = (axis: 'x' | 'y' | 'z', half: number) => reach(axis).forEach((v, i) => expect(Math.abs(v - (i ? half : -half)), `${face} ${axis}`).toBeLessThan(half * 0.2))
      if (face === 'above' || face === 'below') {
        for (const p of points) expect(p.y).toBeCloseTo(face === 'above' ? h : -h, 6)
        spread('x', w)
        spread('z', t)
      } else spread('y', h)
      if (face === 'front') for (const p of points) expect(p.z).toBeCloseTo(t, 6)
      if (face === 'front') spread('x', w)
      if (face === 'left' || face === 'right') for (const p of points) expect(p.x).toBeCloseTo(face === 'left' ? -w : w, 6)
      if (face === 'left' || face === 'right') spread('z', t)
      if (face === 'around') for (const p of points) expect(Math.hypot(p.x, p.z)).toBeCloseTo(w, 6)
    }
  })
  it('turns with the lamp: a wall lamp never shines backwards', () => {
    // At 0 the back faces north (-z); turned by 90° to the left it faces west (-x).
    const back = (drehung: number) => spots(glow('wand', { drehung })).map(({ d }) => (drehung ? -d.x : -d.z))
    for (const drehung of [0, 90]) {
      expect(Math.max(...back(drehung))).toBeLessThan(0.01)
      expect(Math.min(...back(drehung))).toBeCloseTo(-1, 6)
    }
  })
  it('moves with the house', () => {
    const turned = moved(glow('wand'), new THREE.Matrix4().makeRotationY(Math.PI / 2).setPosition(10, 1, 0))
    const g = glow('wand')
    expect(turned.at).toEqual([expect.closeTo(10 + g.at[2], 9), expect.closeTo(1 + g.at[1], 9), expect.closeTo(-g.at[0], 9)])
    // The front looked south (+z) and now looks east (+x).
    expect(Math.max(...spots(turned).map(({ d }) => d.x))).toBeCloseTo(1, 6)
    expect(Math.min(...spots(turned).map(({ d }) => d.x))).toBeGreaterThan(-0.01)
  })
})
