import * as THREE from 'three'
import { describe, expect, it } from 'vitest'
import { chartsOf } from './charts.ts'
import { adapt, exposureFor, mapPicture, skyPicture } from './daylight.ts'
import { outsideOf, type Light } from './rounds.ts'

const light = (change: Partial<Light> = {}) => outsideOf({ kind: 'sonnig', position: { altitude: 30, azimuth: 90 }, ground: 0.2, pits: [], ...change })
const value = (data: Uint16Array, i: number) => THREE.DataUtils.fromHalfFloat(data[i]!)

describe('sky picture', () => {
  it('is brightest at the sun, where three.js looks for it', () => {
    const { data, width, height } = skyPicture(light(), 128)
    let best = 0
    for (let i = 0; i < width * height; i++) if (value(data, i * 4 + 1) > value(data, best * 4 + 1)) best = i
    // three.js: u = atan2(z, x) / 2π + 0.5 and v = asin(y) / π + 0.5; east is +x.
    expect((best % width) / width).toBeCloseTo(0.5, 1)
    expect(Math.floor(best / width) / height).toBeCloseTo(30 / 180 + 0.5, 1)
    const south = skyPicture(light({ position: { altitude: 30, azimuth: 180 } }), 128)
    best = 0
    for (let i = 0; i < width * height; i++) if (value(south.data, i * 4 + 1) > value(south.data, best * 4 + 1)) best = i
    // South is +z.
    expect((best % width) / width).toBeCloseTo(0.75, 1)
  })
  it('shows lit ground below the horizon', () => {
    const { data, width } = skyPicture(light({ position: null }), 64)
    // 10 klx on ground that reflects a fifth, in green nearly neutral.
    expect(value(data, 1)).toBeCloseTo((10 * 0.2) / Math.PI, 1)
    expect(value(data, (width * 5 + 7) * 4 + 1)).toBe(value(data, 1))
  })
})

describe('light map picture', () => {
  it('has each point at its place, and the edge once more around it', () => {
    const group = new THREE.Group().add(new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshStandardMaterial()))
    group.updateMatrixWorld(true)
    const charts = chartsOf(group, 0.5)
    const data = mapPicture(charts, Float32Array.from({ length: charts.texels * 3 }, (_, i) => Math.floor(i / 3)))
    const at = (x: number, y: number) => value(data, (y * charts.width + x) * 4)
    for (const c of charts.charts) {
      expect(at(c.x + 1, c.y + 2)).toBe(c.first + 2 * c.columns + 1)
      expect(at(c.x - 1, c.y - 1)).toBe(c.first)
      expect(at(c.x + c.columns, c.y + 1)).toBe(c.first + 2 * c.columns - 1)
      expect(at(c.x + c.columns, c.y + c.rows)).toBe(c.first + c.columns * c.rows - 1)
    }
  })
})

describe('exposure', () => {
  it('is the same in every room under every sky', () => {
    const inside = [light(), light({ kind: 'bewoelkt' }), light({ position: null }), light({ position: { altitude: -5, azimuth: 0 } })].map((o) => exposureFor(o, false))
    expect(new Set(inside).size).toBe(1)
  })
  it('follows the light outside, but never above that of rooms', () => {
    expect(exposureFor(light(), true)).toBeLessThan(exposureFor(light({ kind: 'bewoelkt' }), true))
    for (const altitude of [-5, 0.01, 1]) expect(exposureFor(light({ position: { altitude, azimuth: 90 } }), true)).toBeLessThanOrEqual(exposureFor(light(), false))
    expect(exposureFor(light({ position: { altitude: -5, azimuth: 90 } }), true)).toBe(exposureFor(light(), false))
  })
  it('changes smoothly, no matter how many pictures a second there are', () => {
    let many = 3
    for (let i = 0; i < 10; i++) many = adapt(many, 0.1, 0.05)
    expect(many).toBeCloseTo(adapt(3, 0.1, 0.5), 9)
    expect(many).toBeGreaterThan(0.1)
    expect(many).toBeLessThan(1)
    expect(adapt(3, 0.1, 60)).toBeCloseTo(0.1, 9)
  })
})
