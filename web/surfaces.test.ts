import * as THREE from 'three'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { Vec3 } from '../kern/plane.ts'
import { testHouse, testPlot } from '../kern/testhouse.ts'
import { parseHouse, parsePlot, parseSurroundings } from '../kern/validate.ts'
import { createWorld } from '../kern/walk.ts'
import { Looks, TextureStore } from './looks.ts'
import { buildScene, toView } from './scene.ts'
import { Surfaces } from './surfaces.ts'

// Ground floor at 100 m, rooms from 0.3 to 9.7 and 0.3 to 7.7, ceiling at 102.7 m; ground at 99.7 m.
beforeEach(() => {
  const context = { measureText: () => ({ width: 100 }), fillRect() {}, fillText() {} }
  vi.stubGlobal('document', { createElement: () => ({ getContext: () => context }) })
})
afterEach(() => vi.unstubAllGlobals())

function build(change: (house: any, plot: any) => void = () => {}, around?: object) {
  const [house, plot]: any[] = [testHouse(), testPlot()]
  change(house, plot)
  const [p, h] = [parsePlot(JSON.stringify(plot)), parseHouse(JSON.stringify(house))]
  const s = around ? parseSurroundings(JSON.stringify({ format: 1, ...around })) : null
  if (!p.ok || !h.ok || s?.ok === false) throw new Error(JSON.stringify([p, h, s]).slice(0, 500))
  const surroundings = s?.ok ? s.value : null
  const { group, glass } = buildScene(createWorld(p.value, h.value), surroundings, {}, new Looks(surroundings, {}, new TextureStore()))
  return new Surfaces(group, glass)
}
const ray = (from: Vec3, to: Vec3) => new THREE.Ray(toView(from), toView(to).sub(toView(from)).normalize())
const model = ({ x, y, z }: THREE.Vector3): Vec3 => [x, -z, y]
const near = (p: Vec3) => p.map((v) => expect.closeTo(v, 4))
const EYE: Vec3 = [5, 3, 101.5]
const REACH = 0.02

describe('what the pointer meets', () => {
  it('meets walls, floor and ceiling where they are, facing the viewer', () => {
    const surfaces = build()
    const at = (to: Vec3) => {
      const hit = surfaces.hit(ray(EYE, to))!
      return [model(hit.point), model(hit.normal)]
    }
    expect(at([0, 3, 101.5])).toEqual([near([0.3, 3, 101.5]), near([1, 0, 0])])
    expect(at([5, 3.001, 90])[0]![2]).toBeCloseTo(100, 4)
    expect(at([5, 3.001, 110])).toEqual([[expect.anything(), expect.anything(), expect.closeTo(102.7, 4)], near([0, 0, -1])])
  })
  it('meets furniture', () => {
    const surfaces = build((h) => (h.geschosse[0].moebel = [{ id: 'm', name: 'Schrank', art: 'block', ort: [1, 3], breite: 1, tiefe: 0.6, hoehe: 2 }]))
    expect(model(surfaces.hit(ray(EYE, [0, 3, 101.5]))!.point)[0]).toBeGreaterThan(1.2)
  })
  it('meets neighbours and the ground outside', () => {
    const surfaces = build((_, p) => (p.nachbargebaeude[0].hoehe_m = 6))
    expect(model(surfaces.hit(ray([15, 2, 101], [30, 2, 101]))!.point)).toEqual(near([20, 2, 101]))
    expect(model(surfaces.hit(ray([15, 2, 101], [15, 2.001, 90]))!.point)[2]).toBeCloseTo(99.7, 4)
  })
  it('meets nothing in the sky', () => {
    expect(build().hit(ray([15, 2, 101], [15, 2.1, 120]))).toBeNull()
  })
  it('is stopped by glass, so that a click on a window measures to the window', () => {
    // The window is 7 to 8.5 m along the south wall, which starts at 0.15.
    const { point } = build().hit(ray([8, 3, 101], [8, -5, 101]))!
    expect(-point.z).toBeGreaterThan(0)
    expect(-point.z).toBeLessThan(0.3)
  })
  it('does not meet ground that is cut away for the cellar', () => {
    const surfaces = build((h) => {
      h.geschosse[0].treppen = []
      h.geschosse.unshift({ id: 'ug', name: 'Keller', hoehe_ok: -2.8, deckenstaerke: 0.3, umriss: h.geschosse[0].umriss, waende: h.geschosse[0].waende.map((w: any) => ({ ...w, id: `ug-${w.id}` })) })
    })
    expect(model(surfaces.hit(ray([5, 3, 99], [5, 3.001, 90]))!.point)[2]).toBeCloseTo(97.2, 4)
    expect(model(surfaces.hit(ray([5, 3, 99], [5, 3.001, 110]))!.point)[2]).toBeCloseTo(99.6, 4)
  })
  it('does not meet marks: the boundary and the lines of clear height', () => {
    const surfaces = build()
    expect(model(surfaces.hit(ray([25, 25, 100.1], [30, 30, 100.1]))?.point ?? new THREE.Vector3())).toEqual(near([0, 0, 0]))
    const attic: Vec3 = [5, 4, 104]
    const heights = Array.from({ length: 80 }, (_, i) => model(surfaces.hit(ray(attic, [5, 0.35 + i * 0.02, 103]))!.point)[2])
    for (const z of heights) expect(z).toBeCloseTo(103, 4)
  })
  it('meets trees and fences', () => {
    const surfaces = build(undefined, { baeume: [{ id: 'b', art: 'laub', ort: [15, 15], hoehe: 8, breite: 5 }], zaeune: [{ id: 'z', verlauf: [[12, -5], [12, 5]], hoehe: 1, staerke: 0.1 }] })
    expect(model(surfaces.hit(ray([15, 5, 104], [15, 15, 104]))!.point)[1]).toBeGreaterThan(10)
    expect(model(surfaces.hit(ray([15, 0, 100.2], [10, 0, 100.2]))!.point)).toEqual(near([12.05, 0, 100.2]))
  })
})

describe('where a point is set', () => {
  const find = (surfaces: Surfaces, from: Vec3, to: Vec3, start: ReturnType<Surfaces['hit']> = null) => surfaces.find([ray(from, to)], start, REACH)
  it('takes the place itself in the middle of a wall', () => {
    expect(find(build(), EYE, [0.3, 3, 101.5])).toMatchObject({ kind: 'free', point: { x: expect.closeTo(0.3, 4) } })
  })
  it('snaps to the corner of the room', () => {
    const { kind, point } = find(build(), EYE, [0.3, 0.33, 100.02])!
    expect([kind, model(point)]).toEqual(['corner', near([0.3, 0.3, 100])])
  })
  it('snaps to the edge between wall and floor', () => {
    const { kind, point } = find(build(), EYE, [0.3, 3, 100.03])!
    expect(kind).toBe('edge')
    expect(model(point)[0]).toBeCloseTo(0.3, 4)
    expect(model(point)[2]).toBeCloseTo(100, 4)
  })
  it('measures the exact clear distance from wall to wall', () => {
    const surfaces = build()
    const start = find(surfaces, EYE, [0.3, 3, 101.5])!
    const end = find(surfaces, EYE, [9.7, 3.04, 101.46], start)!
    expect(end.kind).toBe('square')
    expect(end.point.distanceTo(start.point)).toBeCloseTo(9.4, 4)
    expect(model(end.point)).toEqual(near([9.7, 3, 101.5]))
  })
  it('snaps to the edge of a thing seen in front of something else, just beside it', () => {
    const surfaces = build((h) => (h.geschosse[0].moebel = [{ id: 'm', name: 'Block', art: 'block', ort: [2, 3], breite: 1, tiefe: 1, hoehe: 1 }]))
    // The rays around the pointer still meet it.
    const beside = [[2, 3.52, 100.5], [2, 3.45, 100.5]].map((to) => ray(EYE, to as Vec3))
    expect(surfaces.find(beside, null, 0.05)!.kind).not.toBe('free')
  })
  it('is not attracted by a corner hidden behind a wall', () => {
    const surfaces = build((h) => h.geschosse[0].waende.push({ id: 'innen', von: [2, 0.3], bis: [2, 5], staerke: 0.2 }))
    // Straight behind the partition lies the corner of the room at 0.3, 0.3.
    const hidden = [[0.3, 0.3, 100], [0.3, 0.3, 102.7]] as Vec3[]
    for (const to of hidden) {
      const found = find(surfaces, [5, 3, 101.5], to)!
      expect(model(found.point)[0]).toBeGreaterThan(2)
    }
  })
  it('does not snap on terrain or trees', () => {
    const surfaces = build(undefined, { baeume: [{ id: 'b', art: 'laub', ort: [15, 15], hoehe: 8, breite: 5 }] })
    for (let i = 0; i < 20; i++) {
      expect(find(surfaces, [15, 5, 101.5], [14 + i * 0.1, 8, 99.7])!.kind).toBe('free')
      expect(find(surfaces, [15, 5, 101.5], [14.5 + i * 0.05, 15, 104])!.kind).toBe('free')
    }
  })
  it('finds nothing in the sky', () => {
    expect(find(build(), [15, 2, 101], [15, 2.1, 120])).toBeNull()
  })
})

it('sees a place in the same room, also through glass, but not through a wall', () => {
  const surfaces = build()
  const sees = (to: Vec3) => surfaces.sees(toView([8, 3, 101]), toView(to))
  expect(sees([1, 1, 101])).toBe(true)
  expect(sees([0.3, 1, 101])).toBe(true)
  expect(sees([8, -5, 101])).toBe(true)
  expect(sees([1, -5, 101])).toBe(false)
})
