import * as THREE from 'three'
import { describe, expect, it } from 'vitest'
import type { Sky } from '../kern/sky.ts'
import { Bake, calm, finish, openLight, type Outside } from './bake.ts'
import { chartsOf, type Charts } from './charts.ts'
import { Looks, TextureStore } from './looks.ts'

const material = (albedo = 0) => new THREE.MeshStandardMaterial({ color: new THREE.Color(albedo, albedo, albedo) })
const glass = Object.assign(material(), { transparent: true })
/** A box between two corners; x east, y up. */
function box([x0, y0, z0]: number[], [x1, y1, z1]: number[], mat = material()) {
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(x1! - x0!, y1! - y0!, z1! - z0!), mat)
  mesh.position.set((x0! + x1!) / 2, (y0! + y1!) / 2, (z0! + z1!) / 2)
  return mesh
}
const group = (...meshes: THREE.Object3D[]) => {
  const g = new THREE.Group().add(...meshes)
  g.updateMatrixWorld(true)
  return g
}
/** Without colours, equally bright in all directions unless told otherwise. */
const outside = (change: Partial<Outside> = {}, sky: Partial<Sky> = {}): Outside => ({
  sky: { kind: 'bewoelkt', sun: null, horizontal: Math.PI, luminance: () => 1, ...sky },
  skyColour: [1, 1, 1], sunColour: [1, 1, 1], ground: 0, pits: [], ...change,
})
function bake(charts: Charts, light: Outside, rounds: number[] = [2048]) {
  const task = new Bake(charts, light)
  const all = [0, charts.texels] as const
  const sun = task.sun(...all)
  const solid = task.solid(...all)
  let map = finish(charts, new Float32Array(charts.texels * 3), sun, light, solid)
  rounds.forEach((rays, i) => {
    map = finish(charts, task.gather(map.source, solid, ...all, rays, i), sun, light, solid)
  })
  /** Value at a point of a surface. */
  const at = (point: number[], normal: number[], part: 'diffuse' | 'source' = 'diffuse') => {
    const chart = charts.charts.find((c) => c.normal.every((v, i) => Math.abs(v - normal[i]!) < 1e-6) && Math.abs(c.normal.reduce((s, v, i) => s + v * (point[i]! - c.origin[i]!), 0)) < 1e-3)!
    const place = (axis: readonly number[], size: number, n: number) => Math.round((axis.reduce((s, v, i) => s + v * (point[i]! - chart.origin[i]!), 0) / size) * (n - 1))
    return map[part][(chart.first + place(chart.v, chart.height, chart.rows) * chart.columns + place(chart.u, chart.width, chart.columns)) * 3]!
  }
  return { map, at }
}
const UP = [0, 1, 0]

/** A room 4 × 4 × 3 m inside, walls 0.2 m; the south side (z = 4) has an opening x 1 to 3, y 1 to 2. */
const room = (albedo = 0, open = true) => {
  const m = material(albedo)
  return [
    box([-0.2, -0.2, -0.2], [4.2, 0, 4.2], m), box([-0.2, 3, -0.2], [4.2, 3.2, 4.2], m),
    box([-0.2, 0, -0.2], [0, 3, 4.2], m), box([4, 0, -0.2], [4.2, 3, 4.2], m), box([0, 0, -0.2], [4, 3, 0], m),
    ...(open
      ? [box([0, 0, 4], [4, 1, 4.2], m), box([0, 2, 4], [4, 3, 4.2], m), box([0, 1, 4], [1, 2, 4.2], m), box([3, 1, 4], [4, 2, 4.2], m)]
      : [box([0, 0, 4], [4, 3, 4.2], m)]),
  ]
}
/** Share of the hemisphere's light that reaches a level point from an upright rectangle: the known form factor.
 *  The rectangle stands `d` away, reaches from the point's level to height h and w to one side. */
const factor = (d: number, w: number, h: number) => {
  const [x, y] = [h / d, w / d]
  return (Math.atan(y) - (1 / Math.sqrt(1 + x * x)) * Math.atan(y / Math.sqrt(1 + x * x))) / (2 * Math.PI)
}

describe('things in the open', () => {
  it('get half the sky and half the lit ground', () => {
    const sun = { direction: [0, -Math.sqrt(0.75), 0.5] as [number, number, number], illuminance: 20 }
    // (10 + 0.2 × (10 + 20 × 0.5)) / 2
    expect(openLight(outside({ ground: 0.2 }, { horizontal: 10, sun }))[0]).toBeCloseTo(7, 9)
    // A yellow sun and a blue sky: (10 × 2 + 0.2 × 20) / 2 in blue, (0.2 × 10) / 2 in green.
    const light = openLight(outside({ ground: 0.2, skyColour: [0, 0, 2], sunColour: [0, 1, 0] }, { horizontal: 10, sun }))
    expect(light).toEqual([0, 1, 12].map((v) => expect.closeTo(v, 9)))
    expect(openLight(outside({}, { horizontal: 0, sun: { ...sun, direction: [0, -0.9, -0.4] } }))).toEqual([0, 0, 0])
  })
  it('pass it on in their own colour', () => {
    const wall = box([-0.2, 0, 0], [0, 1, 1])
    // So large and close that the wall sees nothing else.
    const fence = box([0.5, -200, -200], [0.6, 200, 200], new THREE.MeshStandardMaterial({ color: new THREE.Color(1, 0.5, 0.25) }))
    fence.userData = { open: true, blocks: fence.geometry }
    const charts = chartsOf(group(wall, fence), 0.5)
    const { map } = bake(charts, outside(), [512])
    const seen = charts.charts.find((c) => c.normal[0] > 0.9)!
    // Half of the sky's π, as the ground is black.
    expect([...map.diffuse.slice(seen.first * 3, seen.first * 3 + 3)]).toEqual([1, 0.5, 0.25].map((c) => expect.closeTo((c * Math.PI) / 2, 1)))
  })
})

it('reflects the plain colour, also under an image', () => {
  const { material: dressed } = new Looks(null, {}, new TextureStore()).dress({ farbe: '#ff0000' }, 0)
  // As it is once the image has arrived.
  dressed.color.set(0xffffff)
  expect(chartsOf(group(box([0, 0, 0], [1, 1, 1], dressed)), 0.5).charts[0]!.albedo).toEqual([1, 0, 0])
})

describe('light', () => {
  it('is that of the whole sky on open ground', () => {
    const { at } = bake(chartsOf(group(box([0, -1, 0], [2, 0, 2])), 0.5), outside())
    expect(at([1, 0, 1], UP)).toBeCloseTo(Math.PI, 5)
    // A wall sees half the sky; the ground beyond is black here.
    expect(at([2, -0.5, 1], [1, 0, 0])).toBeCloseTo(Math.PI / 2, 2)
  })
  it('does not exist in a closed room, whatever the sun does', () => {
    const light = outside({}, { sun: { direction: [0, -0.8, 0.6], illuminance: 80 } })
    const { map } = bake(chartsOf(group(...room(0.9, false)), 0.25), light, [64, 64, 64])
    const charts = chartsOf(group(...room(0.9, false)), 0.25)
    const inner = charts.charts.filter((c) => {
      const p = c.origin.map((v, i) => v + (c.u[i]! * c.width + c.v[i]! * c.height) / 2)
      return p.every((v, i) => v > -0.01 && v < [4.01, 3.01, 4.01][i]!)
    })
    expect(inner.length).toBeGreaterThanOrEqual(6)
    for (const c of inner) for (let i = c.first * 3; i < (c.first + c.columns * c.rows) * 3; i++) expect(map.source[i]).toBe(0)
  })
  it('comes from the side where the sky is bright', () => {
    // Bright in the north only; the model's north is -z.
    const { at } = bake(chartsOf(group(box([0, 0, 0], [2, 2, 2])), 1), outside({}, { luminance: ([, north]) => (north > 0 ? 1 : 0) }))
    expect(at([1, 1, 0], [0, 0, -1])).toBeCloseTo(Math.PI / 2, 1)
    expect(at([1, 1, 2], [0, 0, 1])).toBe(0)
    expect(at([1, 2, 1], UP)).toBeCloseTo(Math.PI / 2, 1)
  })
  it('comes from the ground beyond as well, with its share of the sun', () => {
    // Level ground gets π from the sky and 10 from the sun at 30°, and reflects half; a wall sees it with half of its hemisphere.
    const sun = { direction: [0, Math.cos(Math.PI / 6), 0.5] as [number, number, number], illuminance: 20 }
    const { at } = bake(chartsOf(group(box([0, 0, 0], [2, 2, 2])), 1), outside({ ground: 0.5 }, { luminance: () => 0, sun }))
    expect(at([1, 1, 2], [0, 0, 1])).toBeCloseTo((0.5 * (Math.PI + 10)) / 2, 1)
  })
  it('that comes through an opening agrees with the known form factor', () => {
    // 8 steps of 0.55 m: the point in the middle lies exactly at 2, 2. Without smoothing.
    const charts = chartsOf(group(...room()), 0.55)
    const floor = charts.charts.find((c) => c.normal[1] > 0.9 && Math.abs(c.origin[1]) < 1e-6)!
    const middle = floor.first + 4 * floor.columns + 4
    expect([...charts.points.slice(middle * 3, middle * 3 + 3)]).toEqual([2, 0.002, 2].map((v) => expect.closeTo(v, 5)))
    const [light] = new Bake(charts, outside()).gather(new Float32Array(charts.texels * 3), new Uint8Array(charts.texels), middle, middle + 1, 50_000, 0)
    // From the middle of the floor the wall's outer edge, 2.2 m away, limits the view at the top and the sides. The inner edge
    // of the sill, 1 m high and 2 m away, hides everything below 1.1 m there.
    expect(light! / Math.PI).toBeCloseTo(2 * (factor(2.2, 1, 2) - factor(2.2, 1, 1.1)), 3)
  })
  it('passes glass at 80 %', () => {
    const open = bake(chartsOf(group(...room()), 0.5), outside(), [512]).at([2, 0, 2], UP)
    const pane = new THREE.Mesh(new THREE.BoxGeometry(2, 1, 0.02), glass)
    pane.position.set(2, 1.5, 4.1)
    const closed = bake(chartsOf(group(...room(), pane), 0.5), outside(), [512]).at([2, 0, 2], UP)
    expect(closed / open).toBeCloseTo(0.8, 5)
  })
  it('bounces: white surfaces under a white sky all end up as bright as the sky', () => {
    // A trench with white sides; the ground beyond is as bright as the sky.
    const trench = group(box([0, -0.2, 0], [2, 0, 2], material(1)), box([-0.2, 0, 0], [0, 2, 2], material(1)), box([2, 0, 0], [2.2, 2, 2], material(1)))
    const beyond = outside({ ground: 1 })
    const { at } = bake(chartsOf(trench, 0.5), beyond, Array(20).fill(128))
    expect(at([1, 0, 1], UP)).toBeCloseTo(Math.PI, 2)
    expect(at([0, 1, 1], [1, 0, 0])).toBeCloseTo(Math.PI, 2)
    const grey = bake(chartsOf(group(...room(0.5)), 0.5), outside({ ground: 1 }), Array(8).fill(256)).at([2, 0, 0.5], UP)
    const black = bake(chartsOf(group(...room(0)), 0.5), outside({ ground: 1 }), [256]).at([2, 0, 0.5], UP)
    expect(grey).toBeGreaterThan(black * 1.5)
  })
})

describe('sun', () => {
  // From the south, 45° high: through the opening it reaches the floor from z = 3 + … to z = 2.
  const light = outside({}, { luminance: () => 0, horizontal: 0, sun: { direction: [0, -Math.SQRT1_2, Math.SQRT1_2], illuminance: 80 } })
  it('falls through the opening onto the floor and nowhere else, and lights the rest by reflection', () => {
    const { at } = bake(chartsOf(group(...room(0.5)), 0.25), light, [512, 512])
    expect(at([2, 0, 2.75], UP, 'source') - at([2, 0, 2.75], UP)).toBeCloseTo(80 * Math.SQRT1_2, 3)
    for (const z of [0.5, 1.5, 3.75]) expect(at([2, 0, z], UP, 'source')).toBe(at([2, 0, z], UP))
    expect(at([2, 3, 2.5], [0, -1, 0])).toBeGreaterThan(1)
  })
})

describe('colour', () => {
  it('of sky, sun and surface each count for themselves', () => {
    const red = new THREE.MeshStandardMaterial({ color: new THREE.Color(0.8, 0.4, 0.1) })
    const charts = chartsOf(group(box([0, -1, 0], [4, 0, 4], red), box([-0.2, 0, 0], [0, 3, 4], red)), 0.5)
    const light = outside({ skyColour: [0.5, 1, 2], sunColour: [2, 1, 0.5] }, { luminance: () => 0, horizontal: 0, sun: { direction: [0, 0, 1], illuminance: 10 } })
    // Only the sun shines, on the floor; the wall gets what the floor passes on.
    const task = new Bake(charts, light)
    const sun = task.sun(0, charts.texels)
    const none = new Uint8Array(charts.texels)
    const { source } = finish(charts, new Float32Array(charts.texels * 3), sun, light, none)
    const floor = charts.charts.find((c) => c.normal[1] > 0.9 && Math.abs(c.origin[1]) < 1e-6)!
    const open = floor.first + 4 * floor.columns + 4
    expect([...source.slice(open * 3, open * 3 + 3)]).toEqual([20, 10, 5].map((v) => expect.closeTo(v, 3)))
    const wall = charts.charts.find((c) => c.normal[0] > 0.9 && Math.abs(c.origin[0]) < 1e-6)!
    const found = [...task.gather(source, none, wall.first + 4, wall.first + 5, 512, 0)]
    expect(found[1]).toBeGreaterThan(0.1)
    expect([found[0]! / found[1]!, found[2]! / found[1]!]).toEqual([(2 * 0.8) / 0.4, (0.5 * 0.1) / 0.4].map((v) => expect.closeTo(v, 3)))
    const sky = new Bake(charts, outside({ skyColour: [0.5, 1, 2] })).gather(new Float32Array(charts.texels * 3), none, open, open + 1, 64, 0)
    expect([sky[0]! / sky[1]!, sky[2]! / sky[1]!]).toEqual([0.5, 2].map((v) => expect.closeTo(v, 5)))
  })
})

describe('sun through glass', () => {
  it('is as strong as the pane lets through', () => {
    const light = outside({}, { luminance: () => 0, horizontal: 0, sun: { direction: [0, -Math.SQRT1_2, Math.SQRT1_2], illuminance: 80 } })
    const pane = new THREE.Mesh(new THREE.BoxGeometry(2, 1, 0.02), glass)
    pane.position.set(2, 1.5, 4.1)
    const { at } = bake(chartsOf(group(...room(), pane), 0.25), light, [16])
    expect(at([2, 0, 2.75], UP, 'source')).toBeCloseTo(0.8 * 80 * Math.SQRT1_2, 3)
  })
})

describe('ground', () => {
  it('on a slope faces its own way', () => {
    // Rises to the north by 45°; the sun stands in the south at 45°, straight above the slope.
    const soil = { columns: 9, rows: 9, height: ([, y]: [number, number]) => y, minX: 0, minY: 0, step: 1, albedo: [0, 0, 0] as [number, number, number] }
    const charts = chartsOf(group(), 0.5, soil)
    const sun = new Bake(charts, outside({}, { sun: { direction: [0, -Math.SQRT1_2, Math.SQRT1_2], illuminance: 80 } })).sun(0, charts.texels)
    expect(sun[4 * 9 + 4]).toBeCloseTo(80, 3)
  })
  it('stays closed above a pit that does not reach down so far', () => {
    const soil = { columns: 21, rows: 21, height: () => 0, minX: -10, minY: -10, step: 1, albedo: [0, 0, 0] as [number, number, number] }
    const outline: [number, number][] = [[0, -4], [4, -4], [4, 0], [0, 0]]
    // The ground lies at 0 and is there only below 1.
    expect(bake(chartsOf(group(box([0, -3.2, 0], [4, -3, 4])), 0.5, soil), outside({ pits: [{ outline, below: 1 }] })).at([2, -3, 2], UP)).toBe(0)
  })
  it('lets light into a pit and none through elsewhere', () => {
    const soil = { columns: 21, rows: 21, height: () => 0, minX: -10, minY: -10, step: 1, albedo: [0, 0, 0] as [number, number, number] }
    const floor = () => group(box([0, -3.2, 0], [4, -3, 4]))
    const covered = bake(chartsOf(floor(), 0.5, soil), outside())
    expect(covered.at([2, -3, 2], UP)).toBe(0)
    // Model coordinates: y north, so the box lies between y = -4 and 0.
    const pit = { outline: [[0, -4], [4, -4], [4, 0], [0, 0]] as [number, number][], below: -5 }
    expect(bake(chartsOf(floor(), 0.5, soil), outside({ pits: [pit] })).at([2, -3, 2], UP)).toBeGreaterThan(0.5)
  })
})

describe('light map', () => {
  it('spreads a single bright point over the points around it, but only in its surface', () => {
    const charts = chartsOf(group(box([0, 0, 0], [4, 1, 4])), 1)
    const c = charts.charts.find((c) => c.normal[1] > 0.9)!
    const light = new Float32Array(charts.texels * 3)
    const at = c.first + 2 * c.columns + 2
    light[at * 3] = 16
    const { diffuse } = finish(charts, light, new Float32Array(charts.texels), outside(), new Uint8Array(charts.texels))
    expect([0, 1, c.columns, c.columns + 1, 2].map((step) => diffuse[(at + step) * 3])).toEqual([4, 2, 2, 1, 0])
    expect(diffuse.reduce((a, b) => a + b, 0)).toBeCloseTo(16, 5)
  })
  it('takes points inside another solid from their neighbours', () => {
    // A wall stands on the middle of a floor: nothing dark may show beside it.
    const charts = chartsOf(group(box([0, -1, 0], [4, 0, 4]), box([1.8, 0, 0], [2.3, 0.01, 4])), 0.25)
    const { at } = bake(charts, outside(), [256])
    expect(at([2, 0, 2], UP)).toBeGreaterThan(3)
  })
  it('knows which points lie on the surface', () => {
    // An L: the notch from 2, 2 to 4, 4 is no surface.
    const shape = new THREE.Shape([[0, 0], [4, 0], [4, 2], [2, 2], [2, 4], [0, 4]].map(([x, y]) => new THREE.Vector2(x, y)))
    const charts = chartsOf(group(new THREE.Mesh(new THREE.ShapeGeometry(shape), material())), 0.5)
    const [c] = charts.charts
    expect([charts.charts.length, c!.columns, c!.rows]).toEqual([1, 9, 9])
    for (let i = 0; i < charts.texels; i++) {
      const [x, y] = charts.points.slice(i * 3)
      if (Math.abs(x! - 2) > 0.1 && Math.abs(y! - 2) > 0.1) expect(charts.covered[i], `${x} ${y}`).toBe(x! < 2 || y! < 2 ? 1 : 0)
    }
  })
  it('stays within bounds for huge and for very many surfaces', () => {
    const huge = chartsOf(group(box([0, 0, 0], [2000, 1, 2000])), 0.2)
    expect(huge.texels).toBeLessThanOrEqual(300_000)
    for (const c of huge.charts) expect(c.x + c.columns).toBeLessThan(huge.width)
    const many = chartsOf(group(...Array.from({ length: 2000 }, (_, i) => box([i * 10, 0, 0], [i * 10 + 8, 3, 0.3]))), 0.2)
    expect(many.charts).toHaveLength(12_000)
    expect(many.texels).toBeLessThanOrEqual(300_000)
    // A long narrow strip alone.
    const strip = chartsOf(group(box([0, 0, 0], [2000, 0.1, 0.1])), 0.2)
    for (const c of strip.charts) expect(Math.max(c.columns, c.rows)).toBeLessThanOrEqual(1022)
  })
  it('gives every point of a surface its own place', () => {
    const charts = chartsOf(group(...room()), 0.5)
    const taken = new Set<number>()
    for (const c of charts.charts) {
      // With its rim, which nothing else may use either.
      for (let y = -1; y <= c.rows; y++) for (let x = -1; x <= c.columns; x++) {
        const place = (c.y + y) * charts.width + c.x + x
        expect(Math.min(c.x + x, c.y + y)).toBeGreaterThanOrEqual(0)
        expect(c.x + x).toBeLessThan(charts.width)
        expect(c.y + y).toBeLessThan(charts.height)
        expect(taken.has(place)).toBe(false)
        taken.add(place)
      }
    }
    expect(taken.size).toBe(charts.charts.reduce((n, c) => n + (c.columns + 2) * (c.rows + 2), 0))
  })
})

describe('smoothing', () => {
  const charts = chartsOf(group(box([0, -1, 0], [8, 0, 8])), 0.2)
  const top = charts.charts.find((c) => c.normal[1] > 0.9)!
  const smooth = (value: (column: number, row: number) => number) => {
    const light = new Float32Array(charts.texels * 3)
    for (let row = 0; row < top.rows; row++) for (let column = 0; column < top.columns; column++) light.fill(value(column, row), (top.first + row * top.columns + column) * 3, (top.first + row * top.columns + column) * 3 + 3)
    const { diffuse } = finish(charts, light, new Float32Array(charts.texels), outside(), new Uint8Array(charts.texels))
    return (column: number, row: number) => diffuse[(top.first + row * top.columns + column) * 3]!
  }
  const inner = Array.from({ length: 30 * 30 }, (_, i) => [5 + (i % 30), 5 + Math.floor(i / 30)] as const)
  it('takes noise away and keeps the average', () => {
    let seed = 1
    const noise = () => ((seed = (seed * 16807) % 2147483647) / 2147483647) * 0.2 - 0.1
    const at = smooth(() => 1 + noise())
    const values = inner.map(([c, r]) => at(c, r))
    const mean = values.reduce((a, b) => a + b) / values.length
    expect(mean).toBeCloseTo(1, 2)
    // Evenly spread noise of 10 % has a standard deviation of 5.8 %.
    expect(Math.sqrt(values.reduce((sum, v) => sum + (v - mean) ** 2, 0) / values.length)).toBeLessThan(0.058 / 10)
  })
  it('leaves an edge of light where it is', () => {
    const at = smooth((column) => (column < 20 ? 1 : 3))
    // The points right at the edge hold values in between, which may pull those beside them by 3 % at most.
    for (const row of [0, 10, 20]) for (const [column, value] of [[17, 1], [18, 1], [21, 3], [22, 3]] as const) expect(Math.abs(at(column, row) / value - 1)).toBeLessThan(0.03)
  })
  it('mixes only points that differ by less than 30 % of their mean', () => {
    const middle = (others: number) => {
      const light = new Float32Array(75).fill(others).fill(1, 36, 39)
      calm({ first: 0, columns: 5, rows: 5 } as (typeof charts.charts)[number], light, new Uint8Array(25).fill(1))
      return light[36]!
    }
    // 1 and 1.367 differ by 31 % of their mean, 1 and 1.327 by 28 %.
    expect(middle(1.367)).toBe(1)
    expect(middle(1.327)).toBeGreaterThan(1.05)
  })
  it('stays dark where there is no light', () => expect(smooth(() => 0)(5, 5)).toBe(0))
})
