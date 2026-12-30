import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { testHouse, testPlot } from '../kern/testhouse.ts'
import { parseHouse, parsePlot } from '../kern/validate.ts'
import { createWorld } from '../kern/walk.ts'
import { Bake } from './bake.ts'
import { chartsOf } from './charts.ts'
import { outsideOf } from './rounds.ts'
import { Looks, TextureStore } from './looks.ts'
import { buildScene, soilOf } from './scene.ts'

// Names and marks are drawn on a canvas, which only a browser has.
beforeEach(() => {
  const context = { measureText: () => ({ width: 100 }), fillRect() {}, fillText() {} }
  vi.stubGlobal('document', { createElement: () => ({ getContext: () => context }) })
})
afterEach(() => vi.unstubAllGlobals())

const looks = () => new Looks(null, {}, new TextureStore())

/** Light from the sky alone inside the rooms of the test house, 10 × 8 m, ground floor at 100 m, attic at 103 m. */
function inside(change: (h: any) => void, { x: [x0, x1], y: [y0, y1] } = { x: [0.29, 9.71], y: [0.29, 7.71] } as { x: [number, number]; y: [number, number] }) {
  const [plot, house]: any[] = [testPlot(), testHouse()]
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
      if (!solid[i] && x > x0 && x < x1 && -z > y0 && -z < y1 && y > from && y < to) found.push(light[i * 3 + 1]!)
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
  const closed = (h: any) => Object.assign(h.geschosse[0], { oeffnungen: [], treppen: [] })
  it.each([['behind the outer wall', { zurueck: 0.5 }], ['with a front down to the floor', { zurueck: 0.5, bis_boden: true }], ['that rises from the outer wall', { zurueck: 0 }]])('finds no gap at a dormer %s', (_, place) => {
    const [, attic] = inside((h) => {
      closed(h)
      h.dach.gauben = [{ id: 'gaube', seite: 'klein', abstand: 3, breite: 4, hoehe: 2.5, ...place }]
    })
    expect(attic!.length).toBeGreaterThan(300)
    expect(Math.max(...attic!)).toBe(0)
  })
  it('comes into the attic through the window of a dormer', () => {
    const [, attic] = inside((h) => {
      closed(h)
      h.dach.gauben = [{ id: 'gaube', seite: 'klein', abstand: 3, breite: 4, zurueck: 0.5, hoehe: 2.5 }]
      h.geschosse[1].oeffnungen = [{ id: 'f', wand: 'gaube', art: 'fenster', abstand: 1, breite: 2, hoehe: 0.8, bruestung: 1.4 }]
    })
    expect(Math.max(...attic!)).toBeGreaterThan(0.5)
  })
  it('finds no gap in a closed outbuilding, and comes in where a side is open', () => {
    const corners = [[12, 0], [16, 0], [16, 6], [12, 6]]
    const garage = (sides: number) => inside((h) => {
      closed(h)
      const [a, b, c, d] = [[12.1, 0.1], [15.9, 0.1], [15.9, 5.9], [12.1, 5.9]]
      h.aussen = { nebengebaeude: [{
        id: 'g', name: 'G', umriss: corners, hoehe_ok: 0, hoehe: 2.5,
        waende: [[a, b], [b, c], [c, d], [d, a]].slice(0, sides).map(([von, bis], i) => ({ id: `g${i}`, von, bis, staerke: 0.2 })),
      }] }
    }, { x: [12.19, 15.81], y: [0.19, 5.81] })[0]!
    expect(garage(4).length).toBeGreaterThan(100)
    expect(Math.max(...garage(4))).toBe(0)
    expect(Math.max(...garage(3))).toBeGreaterThan(1)
  })
  it('does not meet the lines of clear height', () => {
    const [p, h] = [parsePlot(JSON.stringify(testPlot())), parseHouse(JSON.stringify(testHouse()))]
    if (!p.ok || !h.ok) throw new Error('test data')
    const { group, heights } = buildScene(createWorld(p.value, h.value), null, looks())
    expect(heights!.children.length).toBeGreaterThan(0)
    expect(heights!.parent).toBeNull()
    expect(group.children).not.toContain(heights)
  })
  it('comes in through window and door, hardly into an attic without windows', () => {
    const [ground, attic] = inside(() => {})
    expect(Math.max(...ground!)).toBeGreaterThan(1)
    // The attic has no window of its own; the first light only reaches it straight from below, if at all.
    expect(Math.max(...attic!)).toBeLessThan(0.1)
  })
})

it('keeps neighbours of unknown height and marks out of the light, but not known ones', () => {
  const upright = (height: number | null) => {
    const plot: any = testPlot()
    plot.nachbargebaeude[0].hoehe_m = height
    const p = parsePlot(JSON.stringify(plot))
    if (!p.ok) throw new Error('test data')
    const { group } = buildScene(createWorld(p.value, null), null, looks())
    group.updateMatrixWorld(true)
    return chartsOf(group, 0.5).charts.length
  }
  // Four sides, top and bottom.
  expect([upright(6), upright(null)]).toEqual([6, 0])
})
