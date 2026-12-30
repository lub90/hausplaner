import { beforeEach, expect, it, vi } from 'vitest'
import { houseSchema, plotSchema } from '../kern/schema.ts'
import { testHouse, testPlot } from '../kern/testhouse.ts'
import { createWorld } from '../kern/walk.ts'
import * as drawing from './drawing.ts'
import { PlanView, viewerIn, type Viewer } from './planview.ts'
import { TestElement, testDocument } from './testdom.ts'
import { texts } from './texts.ts'

type Raw = ReturnType<typeof testHouse>
const furniture = (id: string, name: string, ort: [number, number]) => ({ id, name, art: 'block' as const, ort, breite: 1, tiefe: 0.6, hoehe: 2 })
const build = (change: (raw: Raw) => void = () => {}) => {
  const raw = testHouse()
  raw.dach!.kniestock = 0.5
  raw.geschosse[0]!.moebel = [furniture('schrank', 'Schrank', [3, 2])]
  change(raw)
  return houseSchema.parse(raw)
}

beforeEach(() => {
  vi.stubGlobal('document', testDocument)
  vi.stubGlobal('addEventListener', () => {})
  return () => {
    vi.unstubAllGlobals()
    vi.restoreAllMocks()
  }
})

function start(house: ReturnType<typeof build> | null = build(), viewer: Viewer | null = { storey: 'eg', at: [5, 4], heading: 0 }) {
  const source = { house, viewer }
  const root = new TestElement('section')
  root.hidden = true
  const view = new PlanView(root as unknown as HTMLElement, { house: () => source.house, viewer: () => source.viewer })
  const page = root.children[0] as TestElement
  const send = (name: string, event: object) => page.listeners.get(name)!({ button: 0, pointerId: 1, preventDefault() {}, ...event })
  /** The pixel of a place in the house while the whole plan is shown. */
  const pixel = (p: [number, number]) => drawing.toPixel(drawing.fit({ minX: 0, maxX: 10, minY: 0, maxY: 8 }, [1400, 1000]), p)
  const click = (p: [number, number]) => {
    const [clientX, clientY] = pixel(p)
    send('pointerdown', { clientX, clientY })
    send('pointerup', { clientX, clientY })
  }
  return {
    source, root, view, page, send, pixel, click,
    storey: () => root.all('button').filter((b) => b.attributes.get('aria-pressed') === 'true').map((b) => b.textContent),
    words: (look?: string) => page.all('text').filter((t) => !look || t.attributes.get('class') === look).map((t) => t.textContent),
    looks: (look: string) => page.children.filter((c) => typeof c !== 'string' && c.attributes.get('class') === look) as TestElement[],
    info: () => root.all('p')[0]!.textContent,
    box: (label: string) => root.all('label').find((l) => l.textContent.includes(label))!.all('input')[0]!,
  }
}

it('opens on the storey where the viewer stands, outside on the ground floor', () => {
  const plan = start(undefined, { storey: 'dg', at: [5, 4], heading: 0 })
  expect(plan.root.hidden).toBe(true)
  plan.view.open()
  expect(plan.root.hidden).toBe(false)
  expect(plan.storey()).toEqual(['Dachgeschoss'])
  plan.view.close()
  expect([plan.root.hidden, plan.view.shown]).toEqual([true, false])
  plan.source.viewer = { storey: null, at: [5, -3], heading: 0 }
  plan.view.open()
  expect(plan.storey()).toEqual(['Erdgeschoss'])
  expect(plan.looks('viewer')).toHaveLength(1)
})

it('shows another storey on a click, without the viewer, who is not there', () => {
  const plan = start()
  plan.view.open()
  expect(plan.looks('viewer')).toHaveLength(1)
  expect(plan.looks('height1')).toEqual([])
  plan.root.button('Dachgeschoss').click()
  expect(plan.storey()).toEqual(['Dachgeschoss'])
  expect(plan.looks('viewer')).toEqual([])
  expect(plan.looks('height1').length).toBeGreaterThan(0)
})

it('follows changes of the house and keeps storey, place and chosen furniture', () => {
  const plan = start()
  plan.view.open()
  plan.click([3, 2])
  expect(plan.info()).toContain('Schrank: 1,00 × 0,60 m, 2,00 m hoch. Abstände: vorn 1,40 · rechts 6,20 · hinten 5,40 · links 2,20')
  const wall = plan.looks('wall')[0]!.attributes.get('d')
  plan.source.house = build((raw) => { raw.geschosse[0]!.moebel![0]!.ort = [4, 2] })
  plan.view.update()
  expect(plan.info()).toContain('links 3,20')
  expect(plan.looks('wall')[0]!.attributes.get('d')).toBe(wall)
})

it('lets go of furniture and storeys that are gone', () => {
  const plan = start()
  plan.view.open()
  plan.click([3, 2])
  plan.source.house = build((raw) => { raw.geschosse[0]!.moebel = [] })
  plan.view.update()
  expect(plan.words('gap')).toEqual([])
  expect(plan.info()).toContain(texts.planUnits)
  plan.root.button('Dachgeschoss').click()
  plan.source.house = build((raw) => { raw.geschosse[1]!.id = 'neu'; raw.geschosse[0]!.treppen![0]!.nach = 'neu'; raw.dach!.geschoss = 'neu' })
  plan.view.update()
  expect(plan.storey()).toEqual(['Erdgeschoss'])
})

it('shows distances of furniture on a click and hides them on the next', () => {
  const plan = start()
  plan.view.open()
  expect(plan.words('gap')).toEqual([])
  plan.click([3, 2])
  expect(plan.words('gap').sort()).toEqual(['1,40', '2,20', '5,40', '6,20'])
  plan.click([3, 2])
  expect(plan.words('gap')).toEqual([])
  plan.click([3, 2])
  plan.click([6, 3])
  expect(plan.words('gap')).toEqual([])
})

it('has switches for all furniture and for the height lines', () => {
  const plan = start(undefined, { storey: 'dg', at: [5, 4], heading: 0 })
  plan.view.open()
  const heights = plan.box(texts.planHeights)
  expect([heights.checked, plan.box(texts.planAllFurniture).checked]).toEqual([true, false])
  heights.checked = false
  heights.onchange!()
  expect(plan.looks('height1')).toEqual([])
  plan.root.button('Erdgeschoss').click()
  const all = plan.box(texts.planAllFurniture)
  all.checked = true
  all.onchange!()
  expect(plan.words('gap')).toHaveLength(4)
})

it('moves with the mouse, which is no click, and zooms at the place under it', () => {
  const plan = start()
  plan.view.open()
  const [x, y] = plan.pixel([3, 2])
  const start0 = plan.looks('floor')[0]!.attributes.get('d')
  plan.send('pointermove', { clientX: 5, clientY: 5 })
  expect(plan.looks('floor')[0]!.attributes.get('d')).toBe(start0)
  plan.send('pointerdown', { clientX: x, clientY: y })
  plan.send('pointermove', { clientX: x + 30, clientY: y })
  plan.send('pointerup', { clientX: x + 30, clientY: y })
  expect(plan.looks('floor')[0]!.attributes.get('d')).not.toBe(start0)
  expect(plan.words('gap')).toEqual([])
  plan.send('wheel', { clientX: x + 30, clientY: y, deltaY: -200, deltaMode: 0 })
  plan.send('pointerdown', { clientX: x + 30, clientY: y })
  plan.send('pointerup', { clientX: x + 30, clientY: y })
  expect(plan.info()).toContain('Schrank')
  plan.root.button(texts.planFit).click()
  expect(plan.looks('floor')[0]!.attributes.get('d')).toBe(start0)
})

it('keeps markup in names as text', () => {
  const plan = start(build((raw) => { raw.geschosse[0]!.moebel![0]!.name = '<b>x</b>' }))
  plan.view.open()
  expect(plan.words('furniture')).toContain('<b>x</b>')
  expect(plan.page.all('b')).toEqual([])
})

it('says why there is no plan', () => {
  const plan = start(null, null)
  plan.view.open()
  expect(plan.info()).toBe(texts.planNoHouse)
  vi.spyOn(console, 'error').mockImplementation(() => {})
  const model = vi.spyOn(drawing, 'planModel')
  model.mockImplementation(() => { throw new Error('x') })
  plan.source.house = build()
  plan.view.update()
  expect(plan.info()).toBe(texts.planFailed)
  expect(plan.page.children).toEqual([])
  model.mockRestore()
  plan.source.house = build()
  plan.view.update()
  expect(plan.looks('wall')).toHaveLength(1)
})

it('knows storey, place and direction of the viewer in the coordinates of the house', () => {
  const house = build((raw) => { raw.lage = { bezugspunkt: [3, 1], drehung: 90, ok_eg_nn: 100 } })
  const world = createWorld(plotSchema.parse(testPlot()), house)
  // Turned to the left: the house's (5, 4) lies at 3 − 4, 1 + 5.
  expect(viewerIn(world, { x: -1, y: 6, feet: 103 }, 120)).toEqual({ storey: 'dg', at: [expect.closeTo(5), expect.closeTo(4)], heading: 30 })
  expect(viewerIn(world, { x: 20, y: 20, feet: 99.7 }, 0)!.storey).toBeNull()
  expect(viewerIn(createWorld(plotSchema.parse(testPlot()), null), { x: 0, y: 0, feet: 99.7 }, 0)).toBeNull()
})
