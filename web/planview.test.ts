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

/** Listeners of the whole page. */
const page = new Map<string, () => void>()
/** What waits for the next picture; null: it comes at once. */
let later: (() => void)[] | null = null

beforeEach(() => {
  later = null
  vi.stubGlobal('document', testDocument)
  vi.stubGlobal('addEventListener', (name: string, listener: () => void) => page.set(name, listener))
  vi.stubGlobal('requestAnimationFrame', (task: () => void) => (later ? later.push(task) : task()))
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
  plan.source.viewer = { storey: null, at: [5, -1], heading: 0 }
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

it('keeps the chosen storey after a change', () => {
  const plan = start()
  plan.view.open()
  plan.root.button('Dachgeschoss').click()
  plan.source.house = build()
  plan.view.update()
  expect(plan.storey()).toEqual(['Dachgeschoss'])
})

it('takes the ground floor, not a cellar, for someone outside or when the storey is gone', () => {
  const cellar = (raw: Raw) => { raw.geschosse.unshift({ id: 'ug', name: 'Keller', hoehe_ok: -2.8, deckenstaerke: 0.3, umriss: raw.geschosse[0]!.umriss }) }
  const plan = start(build(cellar), { storey: null, at: [5, -1], heading: 0 })
  plan.view.open()
  expect(plan.storey()).toEqual(['Erdgeschoss'])
  plan.root.button('Keller').click()
  expect([plan.storey(), plan.looks('viewer')]).toEqual([['Keller'], []])
  plan.root.button('Dachgeschoss').click()
  plan.source.house = build((raw) => { cellar(raw); raw.geschosse[2]!.id = 'neu'; raw.geschosse[1]!.treppen![0]!.nach = 'neu'; raw.dach!.geschoss = 'neu' })
  plan.view.update()
  expect(plan.storey()).toEqual(['Erdgeschoss'])
})

it('keeps the view between storeys and starts afresh when it opens again', () => {
  const plan = start()
  const floor = () => plan.looks('floor')[0]!.attributes.get('d')
  plan.view.open()
  const whole = floor()
  plan.click([3, 2])
  plan.root.button('+').click()
  const near = floor()
  expect(near).not.toBe(whole)
  plan.root.button('Dachgeschoss').click()
  expect(floor()).toBe(near)
  plan.root.button('−').click()
  expect(floor()).toBe(whole)
  plan.root.button('Erdgeschoss').click()
  plan.click([3, 2])
  plan.root.button('+').click()
  plan.view.close()
  plan.view.open()
  expect(floor()).toBe(whole)
  expect(plan.info()).toContain(texts.planUnits)
})

it('says how many numbers have no room', () => {
  const plan = start()
  const draw = vi.spyOn(drawing, 'drawPlan').mockReturnValue({ shapes: [], hidden: 3 })
  plan.view.open()
  expect(plan.info()).toBe(`${texts.planUnits}. ${texts.planHidden(3)}`)
  draw.mockReturnValue({ shapes: [], hidden: 0 })
  plan.view.update()
  expect(plan.info()).toBe(`${texts.planUnits}.`)
})

it('says so when nothing stands beside furniture, and cuts endless names', () => {
  const plan = start(build((raw) => {
    Object.assign(raw.geschosse[0]!, { name: 'g'.repeat(500), waende: [], oeffnungen: [] })
    raw.geschosse[0]!.moebel![0]!.name = 's'.repeat(500)
  }))
  plan.view.open()
  plan.click([3, 2])
  expect(plan.info()).toContain('Abstände: vorn frei · rechts frei · hinten frei · links frei')
  expect(plan.info().length).toBeLessThan(200)
  expect(plan.storey()[0]!.length).toBeLessThan(70)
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
  plan.send('pointermove', { clientX: x + 30, clientY: y + 20 })
  plan.send('pointerup', { clientX: x + 30, clientY: y + 20 })
  const corner = (d: string) => d.match(/[\d.]+/g)!.slice(0, 2).map(Number)
  const [before, after] = [corner(start0!), corner(plan.looks('floor')[0]!.attributes.get('d')!)]
  expect([after[0]! - before[0]!, after[1]! - before[1]!]).toEqual([expect.closeTo(30, 0), expect.closeTo(20, 0)])
  expect(plan.words('gap')).toEqual([])
  plan.send('wheel', { clientX: x + 30, clientY: y + 20, deltaY: -200, deltaMode: 0 })
  plan.send('pointerdown', { clientX: x + 30, clientY: y + 20 })
  plan.send('pointerup', { clientX: x + 30, clientY: y + 20 })
  expect(plan.info()).toContain('Schrank')
  plan.root.button(texts.planFit).click()
  expect(plan.looks('floor')[0]!.attributes.get('d')).toBe(start0)
})

it('takes a trembling hand for a click, but no other button and nothing the browser cancelled', () => {
  const plan = start()
  plan.view.open()
  const [clientX, clientY] = plan.pixel([3, 2])
  const floor = plan.looks('floor')[0]!.attributes.get('d')
  plan.send('pointerdown', { clientX, clientY, button: 2 })
  plan.send('pointerup', { clientX, clientY, button: 2 })
  plan.send('pointerdown', { clientX, clientY })
  plan.send('pointercancel', {})
  plan.send('pointerup', { clientX, clientY })
  expect(plan.words('gap')).toEqual([])
  plan.send('pointerdown', { clientX, clientY })
  plan.send('pointermove', { clientX: clientX + 2, clientY: clientY + 1 })
  plan.send('pointerup', { clientX: clientX + 2, clientY: clientY + 1 })
  expect(plan.words('gap')).toHaveLength(4)
  expect(plan.looks('floor')[0]!.attributes.get('d')).toBe(floor)
})

it('zooms alike for wheels that count lines, never far at once, and does not scroll the page', () => {
  const zoom = vi.spyOn(drawing, 'zoom')
  const plan = start()
  plan.view.open()
  const preventDefault = vi.fn()
  for (const wheel of [{ deltaY: 3, deltaMode: 1 }, { deltaY: 90, deltaMode: 0 }, { deltaY: -9999, deltaMode: 0 }]) plan.send('wheel', { clientX: 1, clientY: 1, preventDefault, ...wheel })
  expect(zoom.mock.calls.map((c) => c[1])).toEqual([Math.exp(-0.18), Math.exp(-0.18), Math.exp(0.6)].map((n) => expect.closeTo(n)))
  expect(preventDefault).toHaveBeenCalledTimes(3)
})

it('draws once for many moves of the mouse, and again when the window changes', () => {
  const plan = start()
  plan.view.open()
  const draw = vi.spyOn(drawing, 'drawPlan')
  later = []
  plan.send('pointerdown', { clientX: 0, clientY: 0 })
  for (let i = 1; i < 10; i++) plan.send('pointermove', { clientX: i * 10, clientY: 0 })
  expect([later.length, draw.mock.calls.length]).toEqual([1, 0])
  later.pop()!()
  expect(draw).toHaveBeenCalledTimes(1)
  plan.send('pointermove', { clientX: 200, clientY: 0 })
  expect(later).toHaveLength(1)
  page.get('resize')!()
  expect(draw).toHaveBeenCalledTimes(2)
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
