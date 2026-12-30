import * as THREE from 'three'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { houseToWorld } from '../kern/house.ts'
import type { Vec3 } from '../kern/plane.ts'
import { testHouse, testPlot } from '../kern/testhouse.ts'
import { parseHouse, parseModel, parsePlot, parseSurroundings } from '../kern/validate.ts'
import { createWorld } from '../kern/walk.ts'
import { Aim } from './aim.ts'
import { Looks, TextureStore } from './looks.ts'
import { buildScene, disposeScene, toView } from './scene.ts'

// Labels are drawn on a canvas, which only a browser has.
beforeEach(() => {
  const context = { measureText: () => ({ width: 100 }), fillRect() {}, fillText() {} }
  vi.stubGlobal('document', { createElement: () => ({ getContext: () => context }) })
})
afterEach(() => vi.unstubAllGlobals())

const UP = Math.tan(Math.PI / 6)

/** The test house, turned by 30° on its plot, with one of every kind of part. */
function setUp(change: (h: any) => void = () => {}) {
  const raw: any = testHouse()
  raw.lage = { bezugspunkt: [3, -2], drehung: 30, ok_eg_nn: 100 }
  raw.geschosse[0].oeffnungen.push({ id: 'loch', wand: 'eg-n', art: 'durchgang', abstand: 4, breite: 1, hoehe: 2 })
  raw.geschosse[0].raeume = [{ id: 'kueche', name: 'Küche', umriss: [[0.3, 0.3], [5, 0.3], [5, 4], [0.3, 4]] }]
  raw.geschosse[0].moebel = [{ id: 'schrank', name: 'Schrank', art: 'block', ort: [2, 2], breite: 1, tiefe: 1, hoehe: 1 }]
  raw.dach.gauben = [{ id: 'gaube', seite: 'klein', abstand: 3, breite: 2, zurueck: 0.5, hoehe: 2.3 }]
  raw.dach.aufbauten = [{ id: 'solar', art: 'solar', seite: 'gross', abstand: 2, breite: 3, zurueck: 1, laenge: 2 }]
  raw.aussen = {
    terrassen: [{ id: 'terrasse', name: 'Terrasse', umriss: [[0, -3], [3, -3], [3, 0], [0, 0]], hoehe_ok: -0.1 }],
    treppen: [{ id: 'stufen', von: [4.5, -1.5], bis: [4.5, -0.5], breite: 1, steigungen: 2, hoehe_von: -0.3, hoehe_bis: 0 }],
    nebengebaeude: [{ id: 'carport', name: 'Carport', umriss: [[11, 0], [15, 0], [15, 5], [11, 5]], hoehe_ok: -0.2, hoehe: 2.5, stuetzen: [{ id: 'pfosten', ort: [14.8, 0.2] }] }],
  }
  change(raw)
  const model: any = { ...testHouse(), lage: { bezugspunkt: [20, 0], drehung: 0, ok_eg_nn: 100 } }
  const parsed = [parsePlot(JSON.stringify(testPlot())), parseHouse(JSON.stringify(raw)), parseModel(JSON.stringify(model)), parseSurroundings(JSON.stringify({ format: 1, gebaeude: [{ name: 'Nachbar', farbe: '#e8e0cf' }] }))] as const
  const [plot, house, neighbour, around] = parsed
  if (!plot.ok || !house.ok || !neighbour.ok || !around.ok) throw new Error(JSON.stringify(parsed))
  const world = createWorld(plot.value, house.value)
  const built = buildScene(world, around.value, { Nachbar: neighbour.value }, new Looks(around.value, {}, new TextureStore()))
  const aim = new Aim(world, built)
  const inView = ([x, y, z]: Vec3) => toView([...houseToWorld(house.value.lage, [x, y]), 100 + z])
  const hit = (from: Vec3, to: Vec3) => {
    const eye = inView(from)
    return aim.hit(new THREE.Ray(eye, inView(to).sub(eye).normalize()))
  }
  return { world, built, aim, hit, inView, sees: (from: Vec3, to: Vec3) => aim.sees(inView(from), inView(to)) }
}

describe('what lies under the pointer', () => {
  const eye: Vec3 = [4, 3, 1.6]
  it.each<[string, Vec3, Vec3, string, Vec3]>([
    ['a wall inside', eye, [0, 3, 1.6], 'eg-w', [0.3, 3, 1.6]],
    ['a wall outside', [-3, 3, 1.6], [0, 3, 1.6], 'eg-w', [0, 3, 1.6]],
    ['the glass of a window', [7.4, 3, 1.1], [7.4, 0, 1.1], 'fenster', [7.4, 0.16, 1.1]],
    ['an open door', [4.5, 3, 1], [4.5, 0, 1], 'tuer', [4.5, 0.15, 1]],
    ['a passage', [4.9, 3, 1], [4.9, 9, 1], 'loch', [4.9, 7.85, 1]],
    ['the floor of a room', eye, [4, 2, 0], 'kueche', [4, 2, 0]],
    ['the floor beside the rooms', eye, [8, 6, 0], 'eg', [8, 6, 0]],
    ['the ceiling', eye, [4, 2.5, 2.7], 'dg', [4, 2.5, 2.7]],
    ['furniture', eye, [2, 2, 0.5], 'schrank', [2.5, 2.25, 0.775]],
    ['the slope of the roof inside', [8, 4, 4.5], [8, 6, 3 + 1 + 2 * UP], 'dach', [8, 6, 3 + 1 + 2 * UP]],
    ['the roof outside', [8, -5, 12], [8, 2, 3 + 1 + 2 * UP + 0.3 / Math.cos(Math.PI / 6)], 'dach', [8, 2, 3 + 1 + 2 * UP + 0.3 / Math.cos(Math.PI / 6)]],
    ['the front of a dormer', [4, -5, 5], [4, 0.5, 4.9], 'gaube', [4, 0.5, 4.9]],
    ['a post', [14.8, -3, 1], [14.8, 0.2, 1], 'pfosten', [14.8, 0.14, 1]],
    ['the roof of a carport', [13, 2, 1], [13, 2, 3], 'carport', [13, 2, 2.3]],
    ['a terrace', [1, -1, 1.5], [1, -1.5, -0.1], 'terrasse', [1, -1.5, -0.1]],
  ])('is %s', (_, from, to, part, place) => {
    const { hit, inView } = setUp()
    const found = hit(from, to)!
    expect(found.part).toBe(part)
    expect(found.point.distanceTo(inView(place))).toBeLessThan(0.02)
    expect(found.distance).toBeCloseTo(found.point.distanceTo(inView(from)), 6)
  })
  it('is a stair, inside and outside, and a part on the roof', () => {
    const { hit } = setUp()
    expect(hit([4, 4.5, 1.5], [4, 6, 1.4])!.part).toBe('treppe')
    expect(hit([4.5, -4, 1.6], [4.5, -0.75, 0])!.part).toBe('stufen')
    expect(hit([3.5, 14, 9], [3.5, 6.3, 5.2])!.part).toBe('solar')
  })
  it('is the ground, but not where the house was dug in', () => {
    const { hit, inView } = setUp((h) => {
      h.geschosse.unshift({ id: 'ug', name: 'Keller', hoehe_ok: -2.8, deckenstaerke: 0.3, umriss: h.geschosse[0].umriss, waende: [], treppen: [{ id: 'kellertreppe', von: [8, 3.3], bis: [4, 3.3], breite: 1, steigungen: 16, nach: 'eg' }] })
    })
    const ground = hit([-5, 3, 1.6], [-6, 3, -0.3])!
    expect(ground.part).toBeNull()
    expect(ground.point.distanceTo(inView([-6, 3, -0.3]))).toBeLessThan(0.02)
    // Down the stairs one passes the height of the ground outside.
    const down = hit([7, 3.3, 1.6], [7, 3.3, -2.8])!
    expect(down.part).toBe('kellertreppe')
    expect(down.point.y).toBeLessThan(98.5)
  })
  it('is the stair for its landing, the terrace for its edge, and the ground also far away', () => {
    const { hit, inView } = setUp((h) => {
      h.geschosse[0].treppen = [{ id: 'treppe', von: [2, 7], bis: [4.16, 7], breite: 1, steigungen: 8, nach: 'dg', podeste: [{ umriss: [[4.16, 5.5], [5.16, 5.5], [5.16, 7.5], [4.16, 7.5]], von: [4.16, 6], bis: [2, 6], steigungen: 8 }] }]
      h.aussen.terrassen[0].hoehe_ok = -0.8
    })
    expect(hit([8, 6.5, 1.8], [4.66, 6.5, 1.5])!.part).toBe('treppe')
    const edge = hit([1, -1.5, 0], [3, -1.5, -0.5])!
    expect(edge.part).toBe('terrasse')
    expect(edge.point.distanceTo(inView([3, -1.5, -0.5]))).toBeLessThan(0.02)
    const lawn = hit([-3, 3, 1.6], [-20, 3, -0.3])!
    expect(lawn.point.distanceTo(inView([-20, 3, -0.3]))).toBeLessThan(0.05)
  })
  it('is the window for the railing in front of it', () => {
    const { hit } = setUp((h) => (h.geschosse[1].oeffnungen = [{ id: 'austritt', wand: 'dg-o', art: 'fenster', abstand: 3, breite: 1.5, hoehe: 1.8, bruestung: 0, gelaender: true }]))
    // The upper rail, outside before the glass.
    const rail = hit([14, 3.9, 3.9], [10, 3.9, 3.9])!
    expect(rail.part).toBe('austritt')
    expect(rail.distance).toBeLessThan(4.1)
  })
  it('is the storey for its ceiling even below a room, for its railing and its plinth', () => {
    const { hit } = setUp((h) => {
      h.geschosse[0].deckenstaerke = 0.1
      h.geschosse[1].raeume = [{ id: 'bad', name: 'Bad', umriss: [[0.3, 0.3], [9.7, 0.3], [9.7, 4], [0.3, 4]] }]
    })
    expect(hit(eye, [4, 2.5, 2.7])!.part).toBe('dg')
    expect(hit([3, 3, 4.5], [3, 5.5, 3.88])!.part).toBe('dg')
    expect(hit([-3, 3, -0.2], [0, 3, -0.2])!.part).toBe('eg')
  })
  it('is never a fence with gaps or something that only marks a place', () => {
    const { world, built, inView } = setUp()
    const blind = (material: THREE.Material) => {
      const sheet = new THREE.Mesh(new THREE.BoxGeometry(6, 6, 6), material)
      sheet.position.copy(inView(eye))
      return sheet
    }
    const [fence, mark] = [blind(new THREE.MeshBasicMaterial({ alphaTest: 0.5 })), blind(new THREE.MeshBasicMaterial())]
    mark.userData.unlit = true
    built.group.add(fence, mark)
    const aim = new Aim(world, built)
    const [from, to] = [inView(eye), inView([0.3, 3, 1.6])]
    expect(aim.hit(new THREE.Ray(from, to.clone().sub(from).normalize()))!.part).toBe('eg-w')
    expect(aim.sees(from, to)).toBe(true)
  })
  it('names no part of a neighbour, whose ids may be the same', () => {
    const { aim } = setUp()
    const found = aim.hit(new THREE.Ray(toView([30, 14, 101.5]), new THREE.Vector3(-0.3, 0, 1).normalize()))!
    expect(found.part).toBeNull()
    expect(found.point.x).toBeGreaterThan(20)
  })
  it('is nothing in the sky', () => expect(setUp().hit([-5, 3, 1.6], [-5, 3, 9])).toBeNull())
})

describe('whether a note is seen', () => {
  const { stringify } = JSON
  it.each<[Vec3, Vec3, boolean]>([
    // On the wall, from both sides.
    [[4, 3, 1.6], [0.3, 3, 1.6], true], [[-3, 3, 1.6], [0.3, 3, 1.6], false], [[4, 3, 1.6], [0, 3, 1.6], false],
    // Almost along the wall.
    [[0.6, 6, 1.6], [0.3, 1, 1.6], true],
    // Through the window, the open door and the passage.
    [[7.4, -4, 1.1], [7.4, 3, 1.1], true], [[4.5, -4, 1], [4.5, 3, 1], true], [[4.9, 12, 1], [4.9, 5, 1], true],
    // On the glass and in the door, from inside and outside.
    [[7.4, 4, 1.1], [7.4, 0.16, 1.1], true], [[7.4, -4, 1.1], [7.4, 0.16, 1.1], true], [[4.5, -4, 1], [4.5, 0.15, 1], true],
    // Through the ceiling, and behind furniture.
    [[4, 3, 1.6], [4, 3, 4], false], [[4, 2, 0.5], [0.3, 2, 0.5], false],
  ])('from %j to %j: %s', (from, to, seen) => expect(setUp().sees(from, to), stringify([from, to])).toBe(seen))
})

it('goes on after the scene was freed', () => {
  const { aim, built, hit } = setUp()
  hit([4, 3, 1.6], [0, 3, 1.6])
  disposeScene(built)
  expect(() => aim.dispose()).not.toThrow()
})
