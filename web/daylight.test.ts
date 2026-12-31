import * as THREE from 'three'
import { describe, expect, it } from 'vitest'
import type { Vec3 } from '../kern/plane.ts'
import { chartsOf, groundUv } from './charts.ts'
import { adapt, exposureFor, hazeOf, mapPicture, photoBrightness, shadowBias, skyPicture, skyTint } from './daylight.ts'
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

describe('sky colours of the project', () => {
  const colours = { oben: '#4060ff', unten: '#ffe0c0' }
  const brightness = ([r, g, b]: Vec3) => 0.2126 * r + 0.7152 * g + 0.0722 * b
  it('change the colour of a clear sky, never how bright it is', () => {
    const tint = skyTint(light(), colours)
    for (const up of [0, 0.3, 1]) expect(brightness(tint(up))).toBeCloseTo(1, 6)
    expect(tint(0)[0]).toBeGreaterThan(tint(0)[2])
    expect(tint(1)[2]).toBeGreaterThan(tint(1)[0])
    expect(skyTint(light(), { oben: '#000000', unten: '#000000' })(1).every(Number.isFinite)).toBe(true)
    // In the picture as well; the upper rows are the last ones.
    const { data, width, height } = skyPicture(light(), 64, colours)
    const at = (width * (height - 1) + 3) * 4
    expect(value(data, at + 2) / value(data, at)).toBeCloseTo(tint(1)[2] / tint(1)[0], 1)
  })
  it('do not count for a cloudy sky or without colours', () => {
    const cloudy = light({ kind: 'bewoelkt' })
    expect(skyTint(cloudy, colours)(0.5)).toEqual(cloudy.skyColour)
    expect(skyTint(light(), null)(0.5)).toEqual(light().skyColour)
  })
  it('give the haze, which gets dark at night, and so do photos', () => {
    const night = light({ position: { altitude: -10, azimuth: 0 } })
    expect(hazeOf(night, colours)).toEqual([0, 0, 0])
    expect(brightness(hazeOf(light(), colours))).toBeGreaterThan(1)
    expect([photoBrightness(night), photoBrightness(light()), photoBrightness(light({ position: null }))]).toEqual([0, 1, 1])
  })
})

describe('light map picture', () => {
  it('finds for every corner of a surface, and for the ground, the points around it', () => {
    const group = new THREE.Group()
    const box = new THREE.Mesh(new THREE.BoxGeometry(3, 1, 2), new THREE.MeshStandardMaterial())
    group.add(box).updateMatrixWorld(true)
    const soil = { columns: 8, rows: 5, height: ([x, y]: [number, number]) => x + 2 * y, minX: -3, minY: 10, step: 1, albedo: [0, 0, 0] as Vec3 }
    const charts = chartsOf(group, 0.5, soil)
    const ground = new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute([-3, 0, -10, 4, 0, -10, 0, 0, -13, 4, 0, -14], 3))
    groundUv(charts, ground)
    const spot = (geometry: THREE.BufferGeometry, i: number) => {
      const uv = geometry.getAttribute('uv1')
      const [x, y] = [uv.getX(i) * charts.width - 0.5, uv.getY(i) * charts.height - 0.5].map(Math.round) as [number, number]
      const c = charts.charts.find((c) => x >= c.x && y >= c.y && x < c.x + c.columns && y < c.y + c.rows)!
      const at = c.first + (y - c.y) * c.columns + x - c.x
      return [...charts.points.slice(at * 3, at * 3 + 3)]
    }
    const position = box.geometry.getAttribute('position')
    for (let i = 0; i < position.count; i++) expect(Math.hypot(...spot(box.geometry, i).map((v, k) => v - position.getComponent(i, k)))).toBeLessThan(0.02)
    for (const [i, x, z] of [[0, -3, -10], [1, 4, -10], [2, 0, -13], [3, 4, -14]] as const) expect(spot(ground, i)).toEqual([x, expect.closeTo(x - 2 * z, 1), z])
  })
  it('keeps a place for things in the open', () => {
    const charts = chartsOf(new THREE.Group(), 0.5)
    const data = mapPicture(charts, new Float32Array(0), [1, 2, 3])
    for (const [x, y] of [[-1, -1], [2, 2], [0, 1]] as const) {
      const at = ((charts.openAt.y + y) * charts.width + charts.openAt.x + x) * 4
      expect([0, 1, 2].map((i) => value(data, at + i))).toEqual([1, 2, 3])
    }
  })
  it('has each point at its place, and the edge once more around it', () => {
    const group = new THREE.Group().add(new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshStandardMaterial()))
    group.updateMatrixWorld(true)
    const charts = chartsOf(group, 0.5)
    const data = mapPicture(charts, Float32Array.from({ length: charts.texels * 3 }, (_, i) => Math.floor(i / 3) + (i % 3) * 200))
    const at = (x: number, y: number) => {
      const [r, g, b] = [0, 1, 2].map((c) => value(data, (y * charts.width + x) * 4 + c)) as Vec3
      expect([g - r, b - r]).toEqual([200, 400])
      return r
    }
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
  it('shows level ground outside equally bright whenever it is brighter there than in rooms', () => {
    for (const o of [light(), light({ position: null }), light({ position: { altitude: 60, azimuth: 180 } })]) {
      const onGround = o.sky.horizontal + (o.sky.sun ? o.sky.sun.illuminance * o.sky.sun.direction[2] : 0)
      expect(exposureFor(o, true) * onGround).toBeCloseTo(6, 6)
    }
  })
  it('rises with lamps on the darker it gets outside, the same in all rooms, and by day stays as it was', () => {
    const at = (altitude: number) => light({ kind: 'bewoelkt', position: { altitude, azimuth: 90 } })
    // 0.3 + 21 × sin 15° = 5.7 klx outside.
    for (const altitude of [15, 40, 90]) expect(exposureFor(at(altitude), false, true)).toBe(exposureFor(at(altitude), false))
    const evening = [10, 5, 1, -1].map((altitude) => exposureFor(at(altitude), false, true))
    expect(evening[0]).toBeGreaterThan(exposureFor(at(10), false))
    expect([...evening].sort((a, b) => a - b)).toEqual(evening)
    // 20 at night, 15 divided by the light outside in the evening: 0.3 + 21 × sin 5° = 2.13 klx.
    expect(exposureFor(at(-1), false, true)).toBe(20)
    expect(exposureFor(at(5), false, true)).toBeCloseTo(15 / (0.3 + 21 * Math.sin(Math.PI / 36)), 6)
    // Just below and above 5 klx, at 12.93°.
    expect(exposureFor(at(12.8), false, true)).toBeGreaterThan(3)
    expect(exposureFor(at(13.1), false, true)).toBe(3)
    // Going out at night changes nothing; on a bright day it does.
    expect(exposureFor(at(-1), true, true)).toBe(exposureFor(at(-1), false, true))
    expect(exposureFor(at(40), true, true)).toBe(exposureFor(at(40), true))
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

describe('three.js', () => {
  it('mixes the haze in before exposure and tone mapping, like the sky', () => {
    const resolve = (text: string): string => text.replace(/#include <(\w+)>/g, (_, name: keyof typeof THREE.ShaderChunk) => resolve(THREE.ShaderChunk[name]))
    for (const name of ['physical', 'basic'] as const) {
      const shader = resolve(THREE.ShaderLib[name].fragmentShader)
      const mix = [...shader.matchAll(/gl_FragColor\.rgb = mix\(.*fogFactor \)/g)]
      expect(mix).toHaveLength(1)
      expect(mix[0]!.index).toBeLessThan(shader.indexOf('gl_FragColor.rgb = toneMapping('))
    }
  })
  it('gets a larger distance between ground and shadow on larger plots, whose shadow pixels are larger', () => {
    expect(shadowBias(10)).toBe(0.03)
    for (const reach of [40, 80, 123, 400]) expect(shadowBias(reach)).toBeGreaterThanOrEqual((2 * 2 * reach) / 4096)
  })
})
