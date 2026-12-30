import { describe, expect, it } from 'vitest'
import { testHouse, testPlot } from '../kern/testhouse.ts'
import { parseHouse, parsePlot } from '../kern/validate.ts'
import type { View } from '../kern/viewpoint.ts'
import { createWorld } from '../kern/walk.ts'
import { Address, lightMark } from './address.ts'

const [house, plot] = [parseHouse(JSON.stringify(testHouse())), parsePlot(JSON.stringify(testPlot()))]
if (!house.ok || !plot.ok) throw new Error('test data')
const world = createWorld(plot.value, house.value)
const other = parseHouse(JSON.stringify({ ...testHouse(), geschosse: testHouse().geschosse.map((g, i) => (i ? g : { ...g, raeume: [{ id: 'nur-b', name: 'Raum', umriss: [[1, 1], [5, 1], [5, 5], [1, 5]] }] })) }))
if (!other.ok) throw new Error('test data')
const worldOfB = createWorld(plot.value, other.value)

function open(hash = '') {
  const page = { hash, shown: 'a' as string | null, world: world as typeof world | null, chosen: [] as string[], stood: [] as View[], marks: {} as DOMStringMap, changes: 0 }
  const address = new Address({
    hash: () => page.hash,
    variants: () => ['a', 'b'],
    shown: () => page.shown,
    choose(variant) {
      page.chosen.push((page.shown = variant))
      page.world = variant === 'b' ? worldOfB : world
    },
    world: () => page.world,
    stand: (view) => void page.stood.push(view),
    marks: page.marks,
    changed: () => void page.changes++,
  })
  return { page, address }
}

describe('the address of the page', () => {
  it('leads to its viewpoint and says so', () => {
    const { page, address } = open('#geschoss=eg&punkt=3,2&neigung=20')
    address.follow()
    expect(page.stood).toEqual([expect.objectContaining({ x: 3, y: 2, pitch: 20 })])
    expect(page.marks).toEqual({ ansicht: '#geschoss=eg&punkt=3,2&neigung=20', fehler: '' })
    expect([address.error, page.changes, page.chosen]).toEqual([null, 1, []])
  })

  it.each(['', '#'])('changes nothing without a viewpoint: „%s“', (hash) => {
    const { page, address } = open(hash)
    address.follow()
    expect([page.stood, page.chosen, address.error]).toEqual([[], [], null])
    expect(page.marks).toEqual({ ansicht: hash, fehler: '' })
  })

  it('shows the variant first, also instead of an old state', () => {
    const { page, address } = open('#variante=b&bauteil=tuer')
    address.follow()
    expect([page.chosen, page.stood.length]).toEqual([['b'], 1])
    address.follow()
    expect(page.chosen).toEqual(['b'])
    page.shown = null
    address.follow()
    expect(page.chosen).toEqual(['b', 'b'])
  })

  it('looks for the place in the variant it has just chosen', () => {
    const { page, address } = open('#variante=b&bauteil=nur-b')
    address.follow()
    expect([address.error, page.stood.length]).toEqual([null, 1])
    page.hash = '#variante=a&bauteil=nur-b'
    address.follow()
    expect([address.error !== null, page.stood.length]).toEqual([true, 1])
  })

  it.each([
    ['#variante=c&bauteil=tuer', '„c“ gibt es nicht'],
    ['#farbe=rot', 'farbe'],
    ['#bauteil=gibtsnicht', 'nicht erreichbar'],
  ])('stays where it is and says what is wrong with %s, until the address is right', (hash, message) => {
    const { page, address } = open(hash)
    address.follow()
    expect(address.error).toContain(message)
    expect(page.marks.fehler).toBe(address.error)
    expect([page.stood, page.chosen, page.changes]).toEqual([[], [], 1])
    page.hash = '#bauteil=tuer'
    address.follow()
    expect([address.error, page.marks.fehler, page.stood.length]).toEqual([null, '', 1])
  })

  it('is followed once after loading, as soon as there is a house or plot', () => {
    const { page, address } = open('#bauteil=tuer')
    page.world = null
    address.arrive()
    expect(page.changes).toBe(0)
    page.world = world
    address.arrive()
    address.arrive()
    expect(page.stood).toHaveLength(1)
  })
})

it('marks how far the light is', () => {
  expect([lightMark({ kind: 'rounds', share: 0.4 }), lightMark({ kind: 'preview', share: 0 }), lightMark({ kind: 'done', share: 1 }), lightMark({ kind: 'failed', share: 0.4 })]).toEqual(['0.4', '0', '1', '-1'])
})
