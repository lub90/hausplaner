import { describe, expect, it, vi } from 'vitest'
import * as dimensions from '../kern/dimensions.ts'
import { overlap, strip, type Vec2 } from '../kern/plane.ts'
import { houseSchema } from '../kern/schema.ts'
import { testHouse } from '../kern/testhouse.ts'
import { drawPlan, fit, furnitureAt, planModel, toHouse, toPixel, zoom, type Options, type Shape, type View } from './drawing.ts'

type Raw = ReturnType<typeof testHouse>
const furniture = (id: string, ort: Vec2, more = {}) => ({ id, name: id, art: 'block' as const, ort, breite: 1, tiefe: 0.6, hoehe: 0.75, ...more })
const model = (change: (raw: Raw) => void = () => {}, storey = 0) => {
  const raw = testHouse()
  raw.dach!.kniestock = 0.5
  raw.geschosse[0]!.raeume = [{ id: 'r', name: 'Wohnen', umriss: [[0.3, 0.3], [9.7, 0.3], [9.7, 7.7], [0.3, 7.7]] }]
  change(raw)
  const house = houseSchema.parse(raw)
  return planModel(house, house.geschosse[storey]!)
}
const size: [number, number] = [1400, 1000]
const options: Options = { size, chosen: null, allFurniture: false, heights: true, viewer: null }
const draw = (m: ReturnType<typeof model>, change: Partial<Options> = {}, view: View = fit(m.plan.box, size)) => drawPlan(m, view, { ...options, ...change })
const textsOf = (shapes: Shape[], look?: string) => shapes.flatMap((s) => (s.kind === 'text' && (!look || s.look === look) ? [s.text] : []))
const paths = (shapes: Shape[], look: string) => shapes.filter((s) => s.kind === 'path' && s.look === look)

describe('view', () => {
  const view = { scale: 50, x: 100, y: 500 }
  it('points up where the house has larger y, and back', () => {
    expect(toPixel(view, [2, 3])).toEqual([200, 350])
    expect(toHouse(view, [200, 350])).toEqual([2, 3])
  })
  it('fits the storey on the page with room around it', () => {
    const box = { minX: -5, maxX: 7, minY: 2, maxY: 10 }
    const v = fit(box, size)
    const [left, bottom] = toPixel(v, [box.minX, box.minY])
    const [right, top] = toPixel(v, [box.maxX, box.maxY])
    expect(Math.min(left, 1400 - right, top, 1000 - bottom)).toBeGreaterThanOrEqual(79.9)
    expect(left).toBeCloseTo(1400 - right)
    expect(fit(box, [50, 50]).scale).toBe(5)
  })
  it('keeps the place under the mouse while zooming, within limits', () => {
    const at: Vec2 = [321, 234]
    const next = zoom(view, 1.7, at)
    expect(next.scale).toBeCloseTo(85)
    expect(toHouse(next, at)).toEqual(toHouse(view, at).map((n) => expect.closeTo(n)))
    expect(zoom(view, 1e6, at).scale).toBe(1500)
    expect(zoom(view, 1e-6, at).scale).toBe(5)
  })
})

describe('drawing', () => {
  it('shows walls, rooms, clear and outer dimensions', () => {
    const { shapes, hidden } = draw(model())
    expect(paths(shapes, 'wall')).toHaveLength(1)
    expect(textsOf(shapes, 'clear').sort()).toEqual(['7,40', '9,40'])
    // 9.40 × 7.40 without the stair of 4 m².
    expect(textsOf(shapes, 'room')).toEqual(['Wohnen', '65,56 m²'])
    expect(textsOf(shapes, 'outer')).toEqual(expect.arrayContaining(['10,00', '8,00', '1,50']))
    expect(hidden).toBe(0)
  })
  it('draws a dimension from wall to wall in the scale of the view', () => {
    const m = model()
    const view = fit(m.plan.box, size)
    const lengths = paths(draw(m).shapes, 'clear').map((s) => s.kind === 'path' && Math.hypot(s.lines[0]![1]![0] - s.lines[0]![0]![0], s.lines[0]![1]![1] - s.lines[0]![0]![1]) / view.scale)
    expect(lengths.sort()).toEqual([expect.closeTo(7.4), expect.closeTo(9.4)])
  })
  it('keeps the size of texts at every zoom', () => {
    const m = model()
    const view = fit(m.plan.box, size)
    const sizes = (v: View) => new Set(draw(m, {}, v).shapes.flatMap((s) => (s.kind === 'text' && s.look === 'clear' ? [s.size] : [])))
    expect(sizes(zoom(view, 1.2, [700, 500]))).toEqual(sizes(view))
  })
  it('shows lines of clear height with their distances, or neither', () => {
    const attic = model(undefined, 1)
    const { shapes } = draw(attic)
    expect(paths(shapes, 'height1').length).toBeGreaterThan(0)
    // (height − 0.5) / tan 30° − 0.3
    expect(textsOf(shapes, 'height1')).toEqual(expect.arrayContaining(['0,57', '0,57', 'lichte Höhe 1 m']))
    expect(textsOf(shapes, 'height2')).toEqual(expect.arrayContaining(['2,30', '2,30', 'lichte Höhe 2 m']))
    const without = draw(attic, { heights: false }).shapes
    expect(without.filter((s) => s.look === 'height1' || s.look === 'height2')).toEqual([])
    expect(textsOf(without, 'clear')).toHaveLength(2)
  })
  it('shows distances of the chosen furniture only, or of all', () => {
    const m = model((raw) => { raw.geschosse[0]!.moebel = [furniture('Schrank', [3, 2]), furniture('Tisch', [7, 4])] })
    const plain = draw(m).shapes
    expect(textsOf(plain, 'gap')).toEqual([])
    expect(textsOf(plain, 'furniture')).toEqual(expect.arrayContaining(['Schrank', 'Tisch', '1,00 × 0,60']))
    const chosen = draw(m, { chosen: 'Schrank' }).shapes
    expect(textsOf(chosen, 'gap').sort()).toEqual(['1,40', '2,20', '5,40', '6,20'])
    expect(paths(chosen, 'chosen').length).toBeGreaterThan(0)
    expect(paths(draw(m, { chosen: 'Schrank', allFurniture: true }).shapes, 'gap')).toHaveLength(8)
    expect(paths(draw(m, { allFurniture: true }).shapes, 'gap')).toHaveLength(8)
  })
  it('draws no line for furniture that touches a wall', () => {
    const m = model((raw) => { raw.geschosse[0]!.moebel = [furniture('Schrank', [3, 0.6])] })
    expect(paths(draw(m, { chosen: 'Schrank' }).shapes, 'gap')).toHaveLength(3)
    const near = model((raw) => { raw.geschosse[0]!.moebel = [furniture('Schrank', [3, 0.61])] })
    const far = draw(near, { chosen: 'Schrank' })
    expect([textsOf(far.shapes, 'gap').includes('0,01'), far.hidden]).toEqual([false, 1])
    // Closer up it is longer than a pixel.
    expect(textsOf(draw(near, { chosen: 'Schrank' }, { scale: 300, x: -200, y: 700 }).shapes, 'gap')).toContain('0,01')
  })
  it('never lets two texts cover each other, says how many dimensions have no room, and shows them closer up', () => {
    const m = model((raw) => { raw.geschosse[0]!.moebel = Array.from({ length: 40 }, (_, i) => furniture(`Teil ${i}`, [1 + (i % 8) * 1.1, 1 + Math.floor(i / 8) * 1.3], { drehung: i * 7 })) })
    const far = draw(m, { allFurniture: true })
    const areas = far.shapes.flatMap((s) => {
      if (s.kind !== 'text') return []
      const angle = (s.turn * Math.PI) / 180
      const half = s.text.length * s.size * 0.28
      const [dx, dy] = [Math.cos(angle) * half, Math.sin(angle) * half]
      return [strip([s.at[0] - dx, s.at[1] - dy], [s.at[0] + dx, s.at[1] + dy], s.size)]
    })
    expect(areas.length).toBeGreaterThan(30)
    expect(areas.filter((a, i) => areas.slice(i + 1).some((b) => overlap(a, b)))).toEqual([])
    expect(far.hidden).toBeGreaterThan(0)
    const near = draw(m, { allFurniture: true }, zoom(fit(m.plan.box, size), 6, [700, 500]))
    expect(near.hidden).toBeLessThan(far.hidden)
  })
  it('stays quick with as much furniture as a file may have', () => {
    const m = model((raw) => { raw.geschosse[0]!.moebel = Array.from({ length: 500 }, (_, i) => furniture(`Teil ${i}`, [0.5 + (i % 25) * 0.37, 0.5 + Math.floor(i / 25) * 0.36], { breite: 0.3, tiefe: 0.3 })) })
    const start = performance.now()
    draw(m, { allFurniture: true })
    // It takes a third of a second; a busy computer needs ten times as long.
    expect(performance.now() - start).toBeLessThan(10_000)
  })
  it('measures each piece of furniture once, however often it is drawn', () => {
    const find = vi.fn(() => ({ front: null, right: null, back: null, left: null }))
    const spy = vi.spyOn(dimensions, 'furnitureGaps').mockReturnValue(find)
    const m = model((raw) => { raw.geschosse[0]!.moebel = [furniture('a', [3, 2]), furniture('b', [7, 4])] })
    spy.mockRestore()
    for (let i = 0; i < 3; i++) draw(m, { allFurniture: true, chosen: 'a' })
    expect(find.mock.calls).toEqual([['a'], ['b']])
  })
  it('counts every number without room once, and only those on the page', () => {
    // A strip of the page 20 pixels wide around one x of the house: no text fits.
    const strip20 = (x: number, change: (raw: Raw) => void = () => {}) => {
      const m = model((raw) => {
        Object.assign(raw.geschosse[0]!, { raeume: [], oeffnungen: [], treppen: [] })
        change(raw)
      })
      return drawPlan(m, { scale: 100, x: 10 - x * 100, y: 900 }, { ...options, size: [20, 1000] }).hidden
    }
    expect(strip20(2.5)).toBe(0)
    expect(strip20(2.5, (raw) => { raw.geschosse[0]!.moebel = [furniture('Schrank', [7, 4])] })).toBe(0)
    const [deep] = model().clear.filter((s) => Math.abs(s.from[0] - s.to[0]) < 0.01)
    expect(strip20(deep!.from[0])).toBe(1)
    expect(strip20(9.85, (raw) => { raw.geschosse[0]!.oeffnungen = [{ id: 'f', wand: 'eg-o', art: 'fenster', abstand: 3, breite: 1, hoehe: 1.2, bruestung: 0.9 }] })).toBe(1)
    expect(strip20(2.5, (raw) => { raw.geschosse[0]!.moebel = [furniture('Schrank', [2.5, 4])] })).toBe(1)
  })
  it('counts the size of a room and of a stair without room', () => {
    // Only one text fits on a page this small, and the furniture is not on it.
    const tiny = (change: (raw: Raw) => void) => {
      const m = model((raw) => {
        Object.assign(raw.geschosse[0]!, { raeume: [], oeffnungen: [], treppen: [] })
        change(raw)
      })
      return drawPlan(m, { scale: 100, x: 10 - 400, y: 10 + 650 }, { ...options, size: [20, 20] }).hidden
    }
    expect(tiny(() => {})).toBe(0)
    expect(tiny((raw) => { raw.geschosse[0]!.raeume = [{ id: 'r', name: 'Bad', umriss: [[3, 5.5], [5, 5.5], [5, 7.5], [3, 7.5]] }] })).toBe(1)
    expect(tiny((raw) => { raw.geschosse[0]!.treppen = [{ id: 't', von: [2, 6.5], bis: [6, 6.5], breite: 1, steigungen: 16, nach: 'dg' }] })).toBe(1)
  })
  it('looks for places for a limited number of texts, but for enough', () => {
    const m = model((raw) => { raw.geschosse[0]!.moebel = Array.from({ length: 500 }, (_, i) => furniture(`T${i}`, [0.5 + (i % 25) * 0.37, 0.5 + Math.floor(i / 25) * 0.36], { breite: 0.3, tiefe: 0.3 })) })
    const written = textsOf(drawPlan(m, fit(m.plan.box, [8000, 6000]), { ...options, size: [8000, 6000], allFurniture: true }).shapes, 'furniture').filter((t) => t.startsWith('T')).length
    expect(written).toBeGreaterThan(100)
    expect(written).toBeLessThanOrEqual(400)
  })
  it('keeps the name of furniture whose size has no room', () => {
    const m = model((raw) => { raw.geschosse[0]!.moebel = [furniture('Regal', [3, 3])] })
    // Two lines are higher than this page, one is not.
    const { shapes, hidden } = drawPlan(m, { scale: 100, x: -200, y: 312 }, { ...options, size: [200, 24] })
    expect([textsOf(shapes, 'furniture'), hidden]).toEqual([['Regal'], 1])
  })
  it('gives no size to a stair that lies hidden under another', () => {
    const m = model()
    const { shapes, hidden } = draw({ ...m, plan: { ...m.plan, stairs: m.plan.stairs.map((s) => ({ ...s, covered: true })) } })
    expect([textsOf(shapes, 'stair'), paths(shapes, 'stair'), paths(shapes, 'covered').length, hidden]).toEqual([[], [], 1, 0])
  })
  it('draws nothing that lies outside the page', () => {
    const m = model((raw) => { raw.geschosse[0]!.moebel = [furniture('Schrank', [3, 2])] })
    expect(draw(m, { allFurniture: true }, { scale: 100, x: 5000, y: 5000 }).shapes.filter((s) => s.look !== 'sign')).toEqual([])
  })
  it('keeps every text on the page', () => {
    const m = model()
    for (const [x, y] of [[0, 0], [700, 1000], [1400, 500]] as Vec2[]) {
      const { shapes } = draw(m, {}, zoom(fit(m.plan.box, size), 2.3, [x, y]))
      for (const s of shapes) if (s.kind === 'text') expect(s.at[0] >= 0 && s.at[1] >= 0 && s.at[0] <= 1400 && s.at[1] <= 1000).toBe(true)
    }
  })
  it('writes the sizes of openings and stairs', () => {
    const { shapes } = draw(model())
    expect(textsOf(shapes, 'opening').sort()).toEqual(['1,00 × 2,10', '1,50 × 2,20 BRH 0,00'])
    // 3 m in 16 steps over 4 m.
    expect(textsOf(shapes, 'stair')).toEqual(['16 Stg. 18,8 / 25,0 cm'])
  })
  it('draws the scale bar as long as it says', () => {
    const m = model()
    for (const factor of [1, 3, 0.3, 18]) {
      const view = zoom(fit(m.plan.box, size), factor, [700, 500])
      const { shapes } = draw(m, {}, view)
      const bar = paths(shapes, 'sign')[1]!
      const [a, b] = bar.kind === 'path' ? bar.lines[0]! : []
      const metres = Number(textsOf(shapes, 'sign')[1]!.replace(' m', '').replace(',', '.'))
      expect(b![0] - a![0]).toBeCloseTo(metres * view.scale)
    }
  })
  it('puts outer dimensions beside their side of the house, the whole length outside', () => {
    const m = model((raw) => { raw.geschosse[0]!.oeffnungen!.push({ id: 'o', wand: 'eg-o', art: 'fenster', abstand: 3, breite: 1.2, hoehe: 1.2, bruestung: 0.9 }) })
    const view = fit(m.plan.box, size)
    const [left, bottom] = toPixel(view, [0, 0])
    const [right, top] = toPixel(view, [10, 8])
    const lines = paths(draw(m).shapes, 'outer').map((s) => (s.kind === 'path' ? s.lines[0]! : []) as [Vec2, Vec2])
    const [flat, steep] = [lines.filter(([a, b]) => a[1] === b[1]), lines.filter(([a, b]) => a[0] === b[0])]
    const rows = (found: [Vec2, Vec2][], axis: 0 | 1) => Object.fromEntries([...new Set(found.map(([a]) => a[axis]))].map((at) => [
      Math.round(at), found.filter(([a]) => a[axis] === at).map(([a, b]) => Number((Math.abs(b[1 - axis]! - a[1 - axis]!) / view.scale).toFixed(2)))]))
    expect(rows(flat, 1)).toEqual({ [Math.round(bottom + 38)]: [4.15, 1, 2, 1.5, 1.35], [Math.round(bottom + 62)]: [10], [Math.round(top - 38)]: [10] })
    expect(rows(steep, 0)).toEqual({ [Math.round(right + 38)]: [3.15, 1.2, 3.65], [Math.round(right + 62)]: [8], [Math.round(left - 38)]: [8] })
  })
  it('marks the viewer and where they look', () => {
    const m = model()
    const view = fit(m.plan.box, size)
    const [mark] = paths(draw(m, { viewer: { at: [5, 4], heading: 90 } }).shapes, 'viewer')
    const [x, y] = toPixel(view, [5, 4])
    expect(mark!.kind === 'path' && mark!.lines[0]![0]).toEqual([expect.closeTo(x), expect.closeTo(y - 16)])
    const [east] = paths(draw(m, { viewer: { at: [5, 4], heading: 0 } }).shapes, 'viewer')
    expect(east!.kind === 'path' && east!.lines[0]![0]).toEqual([expect.closeTo(x + 16), expect.closeTo(y)])
    expect(paths(draw(m).shapes, 'viewer')).toEqual([])
  })
  it('turns the north arrow with the house', () => {
    const tip = (drehung: number) => {
      const [sign] = paths(draw(model((raw) => { raw.lage.drehung = drehung })).shapes, 'sign')
      const [a, b] = sign!.kind === 'path' ? sign!.lines[0]! : []
      return [Math.sign(Math.round(b![0] - a![0])), Math.sign(Math.round(b![1] - a![1]))]
    }
    expect(tip(0)).toEqual([0, -1])
    // The house turned a quarter to the left: north lies to its right.
    expect(tip(90)).toEqual([1, 0])
  })
  it('draws the landing of a stair with two flights', () => {
    const { shapes } = draw(model((raw) => {
      const stair = raw.geschosse[0]!.treppen![0]!
      Object.assign(stair, { bis: [4, 6], steigungen: 8, podeste: [{ umriss: [[4, 5.5], [5, 5.5], [5, 7.5], [4, 7.5]], von: [4, 7], bis: [2, 7], steigungen: 8 }] })
    }))
    expect(textsOf(shapes, 'stair')).toHaveLength(2)
    expect(paths(shapes, 'stair').filter((s) => s.kind === 'path' && s.closed)).toHaveLength(3)
  })
  it('shows a window above the cut as an area on the wall, with its size', () => {
    const m = model((raw) => { raw.geschosse[0]!.oeffnungen!.forEach((o) => Object.assign(o, { art: 'fenster', bruestung: 1.4, hoehe: 0.8 })) })
    const { shapes } = draw(m)
    const raised = paths(shapes, 'raised')
    expect(raised).toHaveLength(m.plan.openings.length)
    expect(raised.every((s) => s.kind === 'path' && s.closed && s.lines[0]!.length === 4)).toBe(true)
    // On top of the wall, or it could not be seen.
    expect(shapes.indexOf(raised[0]!)).toBeGreaterThan(shapes.indexOf(paths(shapes, 'wall')[0]!))
    expect(textsOf(shapes, 'opening').every((t) => t.includes('BRH 1,40'))).toBe(true)
    expect(textsOf(shapes, 'opening')).toHaveLength(m.plan.openings.length)
  })
  it('leaves the size of an outer opening room beside the outer dimensions', () => {
    // Furniture inside takes the place on the other side of the wall.
    const m = model((raw) => { raw.geschosse[0]!.moebel = [furniture('Kommode', [4.5, 0.5], { tiefe: 0.4 }), furniture('Truhe', [7.75, 0.5], { tiefe: 0.4 })] })
    expect(textsOf(draw(m).shapes, 'opening')).toHaveLength(m.plan.openings.length)
  })
  it('draws stairs, openings and a storey without anything in it', () => {
    const { shapes } = draw(model())
    expect(paths(shapes, 'stair').length).toBeGreaterThan(1)
    expect(paths(shapes, 'opening').length).toBeGreaterThan(0)
    const empty = draw(model((raw) => Object.assign(raw.geschosse[0]!, { waende: [], oeffnungen: [], raeume: [], treppen: [] })))
    expect(paths(empty.shapes, 'floor')).toHaveLength(1)
    expect(textsOf(empty.shapes, 'clear')).toEqual([])
  })
  it('cuts endless names', () => {
    const m = model((raw) => { raw.geschosse[0]!.raeume![0]!.name = 'x'.repeat(100_000) })
    expect(Math.max(...textsOf(draw(m).shapes).map((t) => t.length))).toBeLessThan(70)
  })
})

it('finds the furniture under the mouse, the highest first', () => {
  const { storey } = model((raw) => { raw.geschosse[0]!.moebel = [furniture('lampe', [3, 2], { unterkante: 2 }), furniture('tisch', [3, 2], { breite: 2 })] })
  expect(furnitureAt(storey, [3, 2])).toBe('lampe')
  expect(furnitureAt(storey, [3.8, 2])).toBe('tisch')
  expect(furnitureAt(storey, [6, 6])).toBeNull()
})
