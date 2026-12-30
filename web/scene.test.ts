import { describe, expect, it, vi } from 'vitest'
import { testHouse, testPlot } from '../kern/testhouse.ts'
import { parseHouse, parsePlot } from '../kern/validate.ts'
import { createWorld } from '../kern/walk.ts'
import { Bake } from './bake.ts'
import { chartsOf } from './charts.ts'
import { outsideOf } from './rounds.ts'
import { Looks, TextureStore } from './looks.ts'
import { buildScene, soilOf } from './scene.ts'

const looks = () => new Looks(null, {}, new TextureStore())

/** Light from the sky alone inside the rooms of the test house, 10 × 8 m, ground floor at 100 m, attic at 103 m. */
function inside(change: (h: any) => void) {
  const [plot, house]: any[] = [testPlot(), testHouse()]
  // Names of neighbours are drawn on a canvas, which only a browser has.
  plot.nachbargebaeude = []
  change(house)
  const [p, h] = [parsePlot(JSON.stringify(plot)), parseHouse(JSON.stringify(house))]
  if (!p.ok || !h.ok) throw new Error('test data')
  const world = createWorld(p.value, h.value)
  const { group } = buildScene(world, null, looks())
  group.updateMatrixWorld(true)
  const charts = chartsOf(group, 0.5, soilOf(world, null))
  const bake = new Bake(charts, outsideOf({ kind: 'bewoelkt', position: null, ground: 0.2, pits: world.pits }))
  const solid = bake.solid(0, charts.texels)
  const light = bake.gather(new Float32Array(charts.texels * 3), solid, 0, charts.texels, 32, 0)
  const rooms = [{ from: 100, to: 102.6 }, { from: 103, to: 104 }]
  return rooms.map(({ from, to }) => {
    const found: number[] = []
    for (let i = 0; i < charts.texels; i++) {
      const [x, y, z] = charts.points.slice(i * 3) as unknown as [number, number, number]
      if (!solid[i] && x > 0.29 && x < 9.71 && -z > 0.29 && -z < 7.71 && y > from && y < to) found.push(light[i * 3 + 1]!)
    }
    return found
  })
}

describe('daylight in the built house', () => {
  it('has no way in but the openings, neither at joints nor under the roof', () => {
    const [ground, attic] = inside((h) => Object.assign(h.geschosse[0], { oeffnungen: [], treppen: [] }))
    expect(Math.min(ground!.length, attic!.length)).toBeGreaterThan(300)
    expect(Math.max(...ground!)).toBe(0)
    expect(Math.max(...attic!)).toBe(0)
  })
  it('comes in through window and door, hardly into an attic without windows', () => {
    const [ground, attic] = inside(() => {})
    expect(Math.max(...ground!)).toBeGreaterThan(1)
    // The attic has no window of its own; the first light only reaches it straight from below, if at all.
    expect(Math.max(...attic!)).toBeLessThan(0.1)
  })
})

it('keeps neighbours of unknown height and marks out of the light, but not known ones', () => {
  const context = { measureText: () => ({ width: 100 }), fillRect() {}, fillText() {} }
  vi.stubGlobal('document', { createElement: () => ({ getContext: () => context }) })
  const upright = (height: number | null) => {
    const plot: any = testPlot()
    plot.nachbargebaeude[0].hoehe_m = height
    const p = parsePlot(JSON.stringify(plot))
    if (!p.ok) throw new Error('test data')
    const { group } = buildScene(createWorld(p.value, null), null, looks())
    group.updateMatrixWorld(true)
    return chartsOf(group, 0.5).charts.length
  }
  try {
    // Four sides, top and bottom.
    expect([upright(6), upright(null)]).toEqual([6, 0])
  } finally {
    vi.unstubAllGlobals()
  }
})
