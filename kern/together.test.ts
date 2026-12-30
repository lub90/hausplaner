import { describe, expect, it } from 'vitest'
import { compareHouses } from './compare.ts'
import { hints } from './hints.ts'
import { wallShapes } from './house.ts'
import { livingAreas } from './living.ts'
import { measure } from './measures.ts'
import { contains, signedArea, type Vec2 } from './plane.ts'
import { floorPlan } from './plan.ts'
import type { House } from './schema.ts'
import { testHouse, testPlot } from './testhouse.ts'
import { parseHouse, parsePlot } from './validate.ts'
import { visit } from './visit.ts'
import { createWorld } from './walk.ts'

// Dormers, landings and outbuildings in areas, floor plans, comparison, rules and visits.
// 10 × 8 m, attic with a knee wall of 1 m and 30°: 2 m high from 1.7321 m behind the eaves on.

const inner = [[0.3, 0.3], [9.7, 0.3], [9.7, 7.7], [0.3, 7.7]]
/** Its roof is as high as the main one 2.5981 m behind the eaves. */
const dormer = { id: 'gaube', seite: 'klein', abstand: 3, breite: 4, zurueck: 0.5, hoehe: 2.5, wandstaerke: 0.2 }
const window = { id: 'gaubenfenster', wand: 'gaube', art: 'fenster', abstand: 1, breite: 2, hoehe: 0.8, bruestung: 1.4 }
const landing = {
  id: 'treppe', von: [2, 6], bis: [4, 6], breite: 1, steigungen: 8, nach: 'dg',
  podeste: [{ umriss: [[4, 4.5], [5, 4.5], [5, 6.5], [4, 6.5]], von: [4, 5], bis: [2, 5], steigungen: 8 }],
}
const garage = {
  id: 'garage', name: 'Garage', umriss: [[12, 0], [15, 0], [15, 6], [12, 6]], hoehe_ok: 0, hoehe: 2.5,
  waende: [{ id: 'garagenwand', von: [12.1, 0], bis: [12.1, 6], staerke: 0.2 }],
  oeffnungen: [{ id: 'garagentuer', wand: 'garagenwand', art: 'tuer', abstand: 2, breite: 1, hoehe: 2 }],
  stuetzen: [{ id: 'stuetze', ort: [14.9, 3] }],
}

function build(change: (h: any) => void = () => {}): House {
  const raw: any = testHouse()
  raw.geschosse[0].treppen = []
  raw.geschosse.forEach((g: any, i: number) => (g.raeume = [{ id: `raum-${i}`, name: 'Raum', umriss: inner }]))
  change(raw)
  const house = parseHouse(JSON.stringify(raw))
  if (!house.ok) throw new Error(house.errors.join('\n'))
  return house.value
}
const withDormer = (change: object = {}) => (h: any) => (h.dach.gauben = [{ ...dormer, ...change }])
const withWindow = (h: any) => { withDormer()(h); h.geschosse[1].oeffnungen = [{ ...window }] }
const withLanding = (h: any) => (h.geschosse[0].treppen = [structuredClone(landing)])
const withGarage = (h: any) => (h.aussen = { nebengebaeude: [structuredClone(garage)] })
const plot = parsePlot(JSON.stringify(testPlot()))
if (!plot.ok) throw new Error('test plot')
const world = (house: House) => createWorld(plot.value, house)

describe('living area', () => {
  const attic = (change?: (h: any) => void) => livingAreas(build(change), 0).storeys[1]!.rooms[0]!
  it('grows by what a dormer raises above 2 m, between its walls', () => {
    expect(attic().living).toBeCloseTo(56.0987, 3)
    // 3.6 m wide, from 0.7 to 1.7321 m behind the eaves; it counted half before.
    const { floor, living } = attic(withDormer())
    expect(living).toBeCloseTo(56.0987 + (3.6 * 1.03205) / 2, 3)
    // The front stands on the roof, so nothing of the floor is lost.
    expect(floor).toBeCloseTo(69.56, 6)
  })
  it('loses the floor under a front that stands on it', () => {
    const { floor, living } = attic(withDormer({ bis_boden: true }))
    expect(floor).toBeCloseTo(69.56 - 0.8, 6)
    expect(living).toBeCloseTo(56.0987 + (3.6 * 1.03205) / 2 - 0.8 / 2, 3)
  })
  it('stays the same with a dormer lower than 2 m', () => expect(attic(withDormer({ hoehe: 1.9 })).living).toBeCloseTo(56.0987, 3))
  it('leaves out all flights and landings, and the hole above them', () => {
    // Two flights of 2 m² and a landing of 2 m².
    const { storeys } = livingAreas(build(withLanding), 0)
    expect(storeys.map((s) => s.floor)).toEqual([expect.closeTo(63.56, 6), expect.closeTo(63.56, 6)])
  })
})

describe('floor plan', () => {
  const area = (rings: Vec2[][]) => rings.reduce((sum, ring) => sum + signedArea(ring), 0)
  const plan = (change: (h: any) => void, level = 1) => {
    const house = build(change)
    return floorPlan(house, house.geschosse[level]!)
  }
  it('shows a dormer above the cut apart from the walls, with its window', () => {
    const { above, walls, openings } = plan(withWindow)
    // Front 4 m, cheeks from 0.7 to 2.5981 m, all 0.2 m thick.
    expect(area(above)).toBeCloseTo(0.8 + 2 * 0.2 * 1.8981, 3)
    expect(area(walls)).toBeCloseTo(80 - 69.56, 6)
    expect(openings).toMatchObject([{ id: 'gaubenfenster', cut: false, ends: [[4, expect.closeTo(0.6)], [6, expect.closeTo(0.6)]], thickness: 0.2 }])
  })
  it('cuts a dormer where the roof below it is lower than the cut', () => {
    // Knee wall 0.5 m: 1 m is reached 0.866 m behind the eaves.
    const { above, walls, lowWalls } = plan((h) => { withDormer()(h); h.dach.kniestock = 0.5 })
    const at = (rings: Vec2[][], p: Vec2) => rings.some((ring) => contains(ring, p))
    expect([walls, lowWalls, above].map((rings) => at(rings, [5, 0.6]))).toEqual([true, false, false])
    expect([walls, lowWalls, above].map((rings) => at(rings, [3.1, 2]))).toEqual([false, false, true])
    // The outer wall under the slope stays low.
    expect([walls, lowWalls].map((rings) => at(rings, [1, 0.1]))).toEqual([false, true])
  })
  it('counts an outer wall that rises into a dormer as cut', () => {
    const { walls, lowWalls } = plan((h) => { withDormer({ zurueck: 0 })(h); h.dach.kniestock = 0.5 })
    expect(walls.some((ring) => contains(ring, [5, 0.1]))).toBe(true)
    expect(lowWalls.some((ring) => contains(ring, [5, 0.1]))).toBe(false)
  })
  it('draws every flight and landing, below and above', () => {
    for (const level of [0, 1]) {
      const { stairs, landings } = plan(withLanding, level)
      expect(stairs.map(({ id, walk, steps, covered }) => ({ id, walk, steps, covered }))).toEqual([
        { id: 'treppe', walk: [[2, 6], [4, 6]], steps: 8, covered: false },
        { id: 'treppe', walk: [[4, 5], [2, 5]], steps: 8, covered: false },
      ])
      for (const s of stairs) expect([s.rise, s.run]).toEqual([expect.closeTo(3 / 16), expect.closeTo(0.25)])
      expect(landings).toEqual([{ outline: landing.podeste[0]!.umriss, covered: false }])
    }
  })
  it('moves the lines of clear height forward in a dormer', () => {
    const { heights } = plan(withDormer())
    expect(heights.some(({ height, line }) => height === 2 && line.every((p) => Math.abs(p[1] - 0.7) < 1e-6))).toBe(true)
  })
})

describe('comparison', () => {
  const changes = (before: (h: any) => void, change: (h: any) => void) =>
    compareHouses(build(before), build((h) => { before(h); change(h) })).map(({ kind, id, change: what, fields }) => [kind, id, what, fields.map((f) => f.label)])
  it('names dormers and their windows', () => {
    expect(changes(() => {}, withWindow).map((c) => c.slice(0, 3))).toEqual([['Fenster', 'gaubenfenster', 'added'], ['Gaube', 'gaube', 'added']])
    expect(changes(withDormer(), (h) => (h.dach.gauben[0].abstand = 4))).toEqual([['Gaube', 'gaube', 'moved', ['Abstand']]])
    expect(changes(withDormer(), (h) => (h.dach.gauben[0].hoehe = 2.4))).toEqual([['Gaube', 'gaube', 'changed', ['Lichte Höhe']]])
  })
  it('names landings', () => {
    expect(changes(withLanding, (h) => (h.geschosse[0].treppen[0].podeste[0].steigungen = 9))).toEqual([['Treppe', 'treppe', 'changed', ['Podeste']]])
  })
  it('names outbuildings with walls, openings and posts', () => {
    expect(changes(() => {}, withGarage).map((c) => c.slice(0, 3))).toEqual(expect.arrayContaining([
      ['Nebengebäude', 'garage', 'added'], ['Wand', 'garagenwand', 'added'], ['Tür', 'garagentuer', 'added'], ['Stütze', 'stuetze', 'added'],
    ]))
    expect(changes(withGarage, (h) => (h.aussen.nebengebaeude[0].hoehe = 2.6))).toEqual([['Nebengebäude', 'garage', 'changed', ['Lichte Höhe']]])
  })
})

describe('rules', () => {
  it('count outbuildings as ground covered together with terraces, not as house', () => {
    const w = world(build(withGarage))
    expect(measure(w, 'grundflaeche_haus').value).toBeCloseTo(80)
    expect(measure(w, 'grundflaeche_mit_terrassen').value).toBeCloseTo(98)
    expect(measure(w, 'grz_mit_terrassen').value).toBeCloseTo(98 / 2500)
  })
  const setback = { faktor: 0.4, mindestens: 2.5, dach: [], giebel_anteil: 0, ueberstand_bis: 1.5, aussen_bis: 1 }
  it('point out an outbuilding or a dormer that may need a free area of its own', () => {
    // The garage ends at x = 15, 15 m from the boundary at 30.
    expect(measure(world(build(withGarage)), 'abstandsflaeche_reserve', setback).outside).toMatchObject({ name: 'Garage', value: expect.closeTo(12.5) })
    expect(measure(world(build(withDormer())), 'abstandsflaeche_reserve', setback).outside).toMatchObject({ name: 'gaube' })
    expect(measure(world(build()), 'abstandsflaeche_reserve', setback).outside).toBeUndefined()
  })
  it('keep the heights of the main roof', () => {
    for (const name of ['traufhoehe_ueber_eg', 'firsthoehe_ueber_eg'] as const) {
      expect(measure(world(build(withDormer())), name)).toEqual(measure(world(build()), name))
    }
  })
})

it('leads to places in dormers and outbuildings', () => {
  const w = world(build((h) => { withWindow(h); withGarage(h) }))
  for (const bauteil of ['gaube', 'gaubenfenster', 'garage', 'garagenwand', 'garagentuer', 'stuetze']) expect(visit(w, { bauteil }), bauteil).not.toBeNull()
  expect(visit(w, { bauteil: 'gaubenfenster' })!.feet).toBeCloseTo(103)
})

it('warns of furniture over any part of a stair with a landing', () => {
  const found = (ort: Vec2) => hints(world(build((h) => {
    withLanding(h)
    h.geschosse[1].moebel = [{ id: 'kiste', name: 'Kiste', art: 'block', ort, breite: 0.4, tiefe: 0.4, hoehe: 0.5 }]
  }))).filter((t) => t.includes('kiste'))
  expect(found([4.5, 5.5])).toHaveLength(1)
  expect(found([7, 4])).toEqual([])
})

it('closes the sides of a dormer that rises from the outer wall', () => {
  const cheeks = wallShapes(build(withDormer({ zurueck: 0 }))).filter((w) => w.wall.id.startsWith('gaube-'))
  expect(cheeks).toHaveLength(2)
  for (const { bottom, top, length } of cheeks) {
    expect(top[0]![1]).toBeCloseTo(2.5)
    expect(bottom!.at(-1)).toEqual([length, expect.closeTo(2.5)])
    expect(bottom![0]![1]).toBeCloseTo(1, 1)
  }
})

it('checks the materials of outbuilding walls', () => {
  expect(() => build((h) => { withGarage(h); h.aussen.nebengebaeude[0].waende[0].material = 'fehlt' })).toThrow('fehlt')
})
