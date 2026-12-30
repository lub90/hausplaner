import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { testHouse, testPlot } from '../kern/testhouse.ts'
import type { House } from '../kern/schema.ts'
import { parseHouse, parseModel, parsePlot, parseSurroundings } from '../kern/validate.ts'
import { createWorld } from '../kern/walk.ts'
import { Bake } from './bake.ts'
import { chartsOf } from './charts.ts'
import { outsideOf } from './rounds.ts'
import { Looks, TextureStore } from './looks.ts'
import { buildScene, soilOf } from './scene.ts'

// Labels are drawn on a canvas, which only a browser has.
beforeEach(() => {
  const context = { measureText: () => ({ width: 100 }), fillRect() {}, fillText() {} }
  vi.stubGlobal('document', { createElement: () => ({ getContext: () => context }) })
})
afterEach(() => vi.unstubAllGlobals())

const looks = () => new Looks(null, {}, new TextureStore())

/** Light from the sky alone inside the rooms of the test house, 10 × 8 m, ground floor at 100 m, attic at 103 m. */
function inside(change: (h: any) => void) {
  const [plot, house]: any[] = [testPlot(), testHouse()]
  plot.nachbargebaeude = []
  change(house)
  const [p, h] = [parsePlot(JSON.stringify(plot)), parseHouse(JSON.stringify(house))]
  if (!p.ok || !h.ok) throw new Error('test data')
  const world = createWorld(p.value, h.value)
  const { group } = buildScene(world, null, {}, looks())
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
  const upright = (height: number | null) => {
    const plot: any = testPlot()
    plot.nachbargebaeude[0].hoehe_m = height
    const p = parsePlot(JSON.stringify(plot))
    if (!p.ok) throw new Error('test data')
    const { group } = buildScene(createWorld(p.value, null), null, {}, looks())
    group.updateMatrixWorld(true)
    return chartsOf(group, 0.5).charts.length
  }
  // Four sides, top and bottom.
  expect([upright(6), upright(null)]).toEqual([6, 0])
})

const dormer = { id: 'gaube', seite: 'klein', abstand: 3, breite: 4, zurueck: 0.5, hoehe: 2.3, wandstaerke: 0.2 }
it('lets no light in beside a dormer, only through its window', () => {
  const attic = (oeffnungen: object[]) => {
    const [, top] = inside((h) => {
      Object.assign(h.geschosse[0], { oeffnungen: [], treppen: [] })
      h.geschosse[1].oeffnungen = oeffnungen
      h.dach.gauben = [dormer]
    })
    expect(top!.length).toBeGreaterThan(300)
    return Math.max(...top!)
  }
  expect(attic([])).toBe(0)
  expect(attic([{ id: 'blick', wand: 'gaube', art: 'fenster', abstand: 1, breite: 2, hoehe: 0.5, bruestung: 1.7 }])).toBeGreaterThan(0.1)
})

it.each([[0.5], [0]])('finds no gap beside a dormer %d m behind the outer face of the wall', (zurueck) => {
  const [, attic] = inside((h) => {
    Object.assign(h.geschosse[0], { oeffnungen: [], treppen: [] })
    h.dach.gauben = [{ ...dormer, zurueck }]
  })
  expect(attic!.length).toBeGreaterThan(300)
  expect(Math.max(...attic!)).toBe(0)
})

it('draws a neighbour from its model, without its furniture', () => {
  const raw: any = testHouse()
  raw.lage.bezugspunkt = [20, 0]
  raw.dach.gauben = [dormer]
  raw.geschosse[0].moebel = [{ id: 'tisch', name: 'Tisch', art: 'tisch', ort: [3, 3], breite: 1, tiefe: 1, hoehe: 0.7 }]
  const plot = parsePlot(JSON.stringify(testPlot()))
  const model = parseModel(JSON.stringify(raw))
  const around = parseSurroundings(JSON.stringify({ format: 1, gebaeude: [{ name: 'Nachbar', farbe: '#e8e0cf' }] }))
  if (!plot.ok || !model.ok || !around.ok) throw new Error('test data')
  expect(model.value.geschosse[0]!.moebel).toEqual([])
  const height = (models: Record<string, House>) => {
    const { group } = buildScene(createWorld(plot.value, null), around.value, models, looks())
    group.updateMatrixWorld(true)
    const solid = chartsOf(group, 1)
    const top = Math.max(...Array.from({ length: solid.texels }, (_, i) => solid.points[i * 3 + 1]!))
    return { charts: solid.charts.length, top }
  }
  // Ridge at 103 + 1 + 4 · tan 30° m, and the thickness of the roof.
  const { charts, top } = height({ Nachbar: model.value })
  expect(top).toBeCloseTo(104 + 4 * Math.tan(Math.PI / 6) + 0.3 / Math.cos(Math.PI / 6), 1)
  expect(charts).toBeGreaterThan(20)
  expect(height({}).charts).toBe(0)
})
