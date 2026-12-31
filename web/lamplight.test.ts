import * as THREE from 'three'
import { describe, expect, it } from 'vitest'
import { Bake, finish } from './bake.ts'
import { chartsOf, type Charts } from './charts.ts'
import { surface, type Glow } from './glow.ts'
import { answer, calculate, outsideOf, type Light } from './rounds.ts'

// Lamps as sources of light, against known values.

const material = (r = 0, g = r, b = r) => new THREE.MeshStandardMaterial({ color: new THREE.Color(r, g, b) })
const glass = Object.assign(material(), { transparent: true })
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
const lamp = (change: Partial<Glow> = {}): Glow => ({
  at: [2, 2.99, 2], side: [1, 0, 0], front: [0, 0, 1], width: 0.1, depth: 0.1, height: 0.02, round: true, faces: ['below'], klm: 1, colour: [1, 1, 1], ...change,
})
/** The same body as the view draws it. */
const body = ({ at, width, depth, height }: Glow, mat = material(0.8)) => {
  const mesh = new THREE.Mesh(new THREE.CylinderGeometry(0.5, 0.5, 1, 12).scale(width, height, depth), mat)
  mesh.position.set(...at)
  return mesh
}
/** A closed room 4 × 4 × 3 m inside. */
const room = (mat = material()) => [
  box([-0.2, -0.2, -0.2], [4.2, 0, 4.2], mat), box([-0.2, 3, -0.2], [4.2, 3.2, 4.2], mat), box([-0.2, 0, -0.2], [0, 3, 4.2], mat),
  box([4, 0, -0.2], [4.2, 3, 4.2], mat), box([0, 0, -0.2], [4, 3, 0], mat), box([0, 0, 4], [4, 3, 4.2], mat),
]
const night = (lamps: Glow[]): Light => ({ kind: 'bewoelkt', position: { altitude: -90, azimuth: 0 }, ground: 0.2, pits: [], lamps })
const bakeOf = (charts: Charts, lamps: Glow[]) => new Bake(charts, outsideOf(night(lamps)), lamps)
const UP = [0, 1, 0]
const index = ({ charts }: Charts, point: number[], normal: number[]) => {
  const c = charts.find((c) => c.normal.every((v, i) => Math.abs(v - normal[i]!) < 1e-6) && Math.abs(c.normal.reduce((s, v, i) => s + v * (point[i]! - c.origin[i]!), 0)) < 1e-3)!
  const place = (axis: readonly number[], size: number, n: number) => Math.round((axis.reduce((s, v, i) => s + v * (point[i]! - c.origin[i]!), 0) / size) * (n - 1))
  return c.first + place(c.v, c.height, c.rows) * c.columns + place(c.u, c.width, c.columns)
}
const direct = (charts: Charts, lamps: Glow[], point: number[], normal = UP) => {
  const at = index(charts, point, normal)
  return [...bakeOf(charts, lamps).lamps(at, at + 1)]
}
/** Light after some rounds, with smoothing, as the view shows it. */
async function light(charts: Charts, lamps: Glow[], rounds: number[]) {
  const bake = bakeOf(charts, lamps)
  let shown = new Float32Array()
  await calculate(charts, night(lamps), async (job) => answer(bake, job), { parts: 3, rounds, onRound: (map) => (shown = map.diffuse as typeof shown), stopped: () => false })
  return shown
}
/** Average light on the inner surfaces of the room. */
const average = (charts: Charts, shown: Float32Array, hidden: (point: number[]) => boolean = () => false) => {
  const size = [4, 3, 4]
  let [sum, all] = [0, 0]
  for (const c of charts.charts) {
    const axis = c.normal.findIndex((v) => Math.abs(v) > 0.9)
    // Inner surfaces face the middle.
    const inner = Math.abs(c.normal[axis]!) > 0.999 && Math.abs(c.origin[axis]! - (c.normal[axis]! > 0 ? 0 : size[axis]!)) < 1e-3 && c.width * c.height > 4
    if (!inner) continue
    const step = (c.width / (c.columns - 1)) * (c.height / (c.rows - 1))
    for (let at = c.first; at < c.first + c.columns * c.rows; at++) {
      let w = step
      for (const k of [0, 1, 2]) {
        const v = charts.points[at * 3 + k]!
        // Points on the edges stand for half of the area, those beyond the room for none.
        if (k !== axis) w *= v < -0.02 || v > size[k]! + 0.02 ? 0 : v < 0.02 || v > size[k]! - 0.02 ? 0.5 : 1
      }
      if (!hidden([...charts.points.slice(at * 3, at * 3 + 3)])) sum += w * shown[at * 3 + 1]!
      all += w
    }
  }
  expect(all).toBeCloseTo(2 * 16 + 4 * 12, 3)
  return sum / all
}

describe('light of a lamp', () => {
  const floor = () => chartsOf(group(box([0, -0.2, 0], [4, 0, 4])), 0.5)
  it('falls off with distance and angle as known', () => {
    // Straight below a disc of radius r at a distance d: Φ / (π (r² + d²)).
    const d = 2.98 - 0.002
    expect(direct(floor(), [lamp()], [2, 0, 2])[1]).toBeCloseTo(1 / (Math.PI * (0.05 ** 2 + d ** 2)), 4)
    // 2 m aside: twice the cosine and twice the squared distance, together cos⁴.
    const cos = d / Math.hypot(d, 2)
    expect(direct(floor(), [lamp()], [4, 0, 2])[1]! / (cos ** 4 / (Math.PI * d * d))).toBeCloseTo(1, 1)
    expect(direct(floor(), [lamp({ klm: 3 })], [2, 0, 2])[1]! / direct(floor(), [lamp()], [2, 0, 2])[1]!).toBeCloseTo(3, 6)
  })
  it('has the colour of the lamp, and lamps add up', () => {
    const warm = lamp({ colour: [1.5, 0.9, 0.4] })
    const [r, g, b] = direct(floor(), [warm], [2, 0, 2])
    expect([r! / g!, b! / g!]).toEqual([1.5 / 0.9, 0.4 / 0.9].map((v) => expect.closeTo(v, 5)))
    const both = direct(floor(), [warm, lamp({ at: [3, 2.99, 3] })], [2, 0, 2])
    expect(both[0]).toBeCloseTo(r! + direct(floor(), [lamp({ at: [3, 2.99, 3] })], [2, 0, 2])[0]!, 3)
  })
  it('comes whole into the room, reflected by white walls as often as known', async () => {
    // Average light in a closed room: Φ / (surface × (1 − share reflected)).
    const pendant = lamp({ at: [2, 2, 2], width: 0.4, depth: 0.4, height: 0.25, faces: ['below', 'above', 'around'] })
    const black = chartsOf(group(...room()), 0.2)
    expect(average(black, await light(black, [pendant], [1])) / (1 / 80)).toBeCloseTo(1, 1)
    const grey = chartsOf(group(...room(material(0.5))), 0.2)
    expect(average(grey, await light(grey, [pendant], [32, 32, 32, 64, 64, 64, 64])) / (1 / 80 / 0.5)).toBeCloseTo(1, 1)
  })
  it('of a lamp right at the ceiling is neither lost in it nor held back by its own body', async () => {
    const flat = lamp({ at: [2, 2.95, 2], width: 0.4, depth: 0.4, height: 0.1, faces: ['below', 'around'] })
    const charts = chartsOf(group(...room(), body(flat, material())), 0.1)
    const shown = await light(charts, [flat], [1])
    // The ceiling behind the lamp gets none; what the map holds there only avoids a dark rim.
    expect(average(charts, shown, ([x, y, z]) => y! > 2.99 && Math.hypot(x! - 2, z! - 2) < 0.2) / (1 / 80)).toBeCloseTo(1, 1)
    // No dark spot behind it, and nothing without end beside it.
    expect(shown[index(charts, [2, 3, 2], [0, -1, 0]) * 3]).toBeGreaterThan(0.01)
    expect(Math.max(...shown)).toBeLessThan(2 * flat.klm / surface(flat))
  })
  it('of a wall lamp comes whole into the room as well', async () => {
    const wall = lamp({ at: [2, 1.8, 0.06], width: 0.2, depth: 0.12, height: 0.25, round: false, faces: ['below', 'above', 'front', 'sides'] })
    const box1 = box([1.9, 1.675, 0], [2.1, 1.925, 0.12])
    const charts = chartsOf(group(...room(), box1), 0.05)
    const hidden = ([x, y, z]: number[]) => z! < 0.01 && Math.abs(x! - 2) < 0.1 && Math.abs(y! - 1.8) < 0.125
    expect(average(charts, await light(charts, [wall], [1]), hidden) / (1 / 80)).toBeCloseTo(1, 1)
  })
  it('takes on the colour of what reflects it', async () => {
    const red = box([-0.2, 0, 0], [0, 3, 4], material(0.8, 0.2, 0.2))
    const charts = chartsOf(group(box([0, -0.2, 0], [4, 0, 4]), red), 0.25)
    // Far from the source but close to the wall.
    const shown = await light(charts, [lamp({ at: [1, 2.9, 2] })], [256])
    const at = index(charts, [0.25, 0, 2], UP) * 3
    expect(shown[at]! / shown[at + 1]!).toBeGreaterThan(1.02)
    expect(shown[at + 1]).toBeCloseTo(shown[at + 2]!, 6)
  })
})

describe('shadows of lamplight', () => {
  it('end at walls and ceilings, even close to the edge', () => {
    // A second room lies east of the first, a third one above.
    const charts = chartsOf(group(...room(), box([4.2, -0.2, 0], [8, 0, 4]), box([-0.2, 3.2, -0.2], [4.2, 3.21, 4.2])), 0.2)
    const all = bakeOf(charts, [lamp({ at: [2, 2, 2], faces: ['below', 'above', 'around'] })])
    for (const [point, normal] of [[[4.2, 0, 2], UP], [[6, 0, 2], UP], [[2, 3.21, 2], UP], [[0, 3.21, 0], UP]] as const) {
      const at = index(charts, [...point], [...normal])
      expect([...all.lamps(at, at + 1)], String(point)).toEqual([0, 0, 0])
    }
  })
  it('leave light behind an open door, and 80 % of it behind glass', () => {
    const wall = [box([4, 0, 0], [4.2, 3, 1.5]), box([4, 0, 2.5], [4.2, 3, 4]), box([4, 2, 1.5], [4.2, 3, 2.5])]
    const floor = box([0, -0.2, 0], [8, 0, 4])
    const [open, behind, beside] = [[6, 0, 2], [6, 0, 2], [5, 0, 3.8]]
    const through = direct(chartsOf(group(floor, ...wall), 0.2), [lamp({ at: [2, 2.5, 2] })], open!)[1]!
    // Aside of the way through the door it stays dark.
    expect(direct(chartsOf(group(floor, ...wall), 0.2), [lamp({ at: [2, 2.5, 2] })], beside!)[1]).toBe(0)
    expect(through).toBeGreaterThan(0.001)
    const pane = box([4.09, 0, 1.5], [4.11, 2, 2.5], glass)
    expect(direct(chartsOf(group(box([0, -0.2, 0], [8, 0, 4]), ...wall, pane), 0.2), [lamp({ at: [2, 2.5, 2] })], behind!)[1]! / through).toBeCloseTo(0.8, 5)
  })
  it('fall under a table, half as dark where half of the lamp shows', () => {
    const large = lamp({ at: [2, 2, 2], width: 1, depth: 1, round: false })
    const table = box([0, 1, 0], [2, 1.05, 4])
    const charts = () => chartsOf(group(box([0, -0.2, 0], [4, 0, 4]), table), 0.25)
    const open = chartsOf(group(box([0, -0.2, 0], [4, 0, 4])), 0.25)
    expect(direct(charts(), [large], [0.5, 0, 2])[1]).toBe(0)
    // Its edge hides the left half of the lamp from the point below.
    expect(direct(charts(), [large], [2, 0, 2])[1]! / direct(open, [large], [2, 0, 2])[1]!).toBeCloseTo(0.5, 1)
  })
})

describe('bounds', () => {
  it('count only the 64 strongest lamps at each point', () => {
    const charts = chartsOf(group(box([0, -0.2, 0], [4, 0, 4])), 0.5)
    const one = direct(charts, [lamp()], [2, 0, 2])[1]!
    const weak = Array.from({ length: 30 }, () => lamp({ klm: 0.001 }))
    expect(direct(charts, [...weak, ...Array.from({ length: 70 }, () => lamp())], [2, 0, 2])[1]! / one).toBeCloseTo(64, 1)
  })
  it('never lose a lamp close by to brighter ones far away or hidden', () => {
    const charts = () => chartsOf(group(box([0, -0.2, 0], [4, 0, 4]), box([-1, 3, -1], [5, 3.2, 5])), 0.5)
    const alone = direct(charts(), [lamp()], [2, 0, 2])[1]!
    const far = Array.from({ length: 80 }, () => lamp({ at: [500, 2, 2], klm: 10, faces: ['below', 'around'] }))
    expect(direct(charts(), [...far, lamp()], [2, 0, 2])[1]!).toBeGreaterThan(alone * 0.99)
    // On the storey above, behind the ceiling, and much stronger. 512 are looked at.
    const above = (length: number) => Array.from({ length }, () => lamp({ at: [2, 5, 2], klm: 100 }))
    expect(direct(charts(), [...above(511), lamp()], [2, 0, 2])[1]! / alone).toBeCloseTo(1, 1)
    expect(direct(charts(), [...above(512), lamp()], [2, 0, 2])[1]).toBe(0)
  })
  it('stay finite for the strongest and smallest lamp right beside a wall', async () => {
    const tiny = lamp({ at: [0.006, 1.5, 2], width: 0.01, depth: 0.01, height: 0.01, klm: 100, faces: ['below', 'above', 'around'] })
    const charts = chartsOf(group(...room(material(0.5)), body(tiny)), 0.25)
    expect((await light(charts, [tiny], [16])).every((v) => Number.isFinite(v) && v >= 0)).toBe(true)
  })
  it('need no lamps: then it is dark', async () => {
    const charts = chartsOf(group(...room()), 0.5)
    expect((await light(charts, [], [4])).every((v) => v === 0)).toBe(true)
  })
  it('do not count the light of a lamp twice when rays meet it', async () => {
    const pendant = lamp({ at: [2, 1.5, 2], width: 1, depth: 1, height: 1, faces: ['below', 'above', 'around'] })
    // Black walls and a black lamp: what a ray finds there must be nothing.
    const charts = chartsOf(group(...room(), body(pendant, material())), 0.25)
    const at = index(charts, [2, 0, 0.5], UP)
    const bake = bakeOf(charts, [pendant])
    const source = finish(charts, bake.lamps(0, charts.texels), new Float32Array(charts.texels), outsideOf(night([])), new Uint8Array(charts.texels)).source
    expect([...bake.gather(source, new Uint8Array(charts.texels), at, at + 1, 64, 0)]).toEqual([0, 0, 0])
  })
})
