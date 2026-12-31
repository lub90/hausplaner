import * as THREE from 'three'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { Vec2 } from '../kern/plane.ts'
import type { SunPosition } from '../kern/sun.ts'
import { testHouse, testPlot } from '../kern/testhouse.ts'
import { parseHouse, parsePlot, parseSurroundings } from '../kern/validate.ts'
import { createWorld } from '../kern/walk.ts'
import { Bake, type LightMap } from './bake.ts'
import { chartsOf, type Charts } from './charts.ts'
import { glowsOf } from './glow.ts'
import { Looks, TextureStore } from './looks.ts'
import { answer, calculate, outsideOf, type Light } from './rounds.ts'
import { buildScene, disposeScene, lightLamps, soilOf } from './scene.ts'

// Light in the house as it is built, not in test shapes. Ground floor at 100 m, walls 0.3 m, one window to the south.
beforeEach(() => {
  const context = { measureText: () => ({ width: 100 }), fillRect() {}, fillText() {} }
  vi.stubGlobal('document', { createElement: () => ({ getContext: () => context }) })
})
afterEach(() => vi.unstubAllGlobals())

interface Change {
  house?: ((h: any) => void) | null
  plot?: (p: any) => void
  around?: object
  /** Only the ground floor below a flat roof, which is quicker. */
  single?: boolean
}
function build({ house, plot, around, single }: Change) {
  const [rawPlot, rawHouse]: any[] = [testPlot(), testHouse()]
  rawPlot.nachbargebaeude = []
  plot?.(rawPlot)
  house?.(rawHouse)
  if (single) {
    rawHouse.geschosse = rawHouse.geschosse.slice(0, 1)
    Object.assign(rawHouse.dach, { form: 'flachdach', geschoss: 'eg', neigung: 0, kniestock: 2.7 })
  }
  const [p, h] = [parsePlot(JSON.stringify(rawPlot)), parseHouse(JSON.stringify(rawHouse))]
  const s = around ? parseSurroundings(JSON.stringify({ format: 1, ...around })) : null
  if (!p.ok || !h.ok || s?.ok === false) throw new Error(JSON.stringify([p, h, s]).slice(0, 500))
  const world = createWorld(p.value, house === null ? null : h.value)
  const surroundings = s?.ok ? s.value : null
  const built = buildScene(world, surroundings, {}, new Looks(surroundings, {}, new TextureStore()))
  // Rays cannot meet the labels at these lines without a camera.
  built.heights?.removeFromParent()
  built.group.updateMatrixWorld(true)
  return { world, built, soil: soilOf(world, surroundings) }
}
async function lit(change: Change, { position = null as SunPosition | null, size = 0.2, rounds = [48, 32] } = {}) {
  const { world, built, soil } = build(change)
  const charts = chartsOf(built.group, size, soil)
  const light: Light = { kind: position ? 'sonnig' : 'bewoelkt', position, ground: 0.2, pits: world.pits }
  const bake = new Bake(charts, outsideOf(light))
  let map: LightMap | null = null
  await calculate(charts, light, async (job) => answer(bake, job), { parts: 1, rounds, onRound: (m) => (map = m), stopped: () => false })
  return { charts, map: map!, bake, world, built }
}
/** Green values of all points for which `where` holds; x east, y north, z up. */
const values = (charts: Charts, light: Float32Array, where: (p: number[], n: number[]) => boolean) => {
  const found: number[] = []
  for (let i = 0; i < charts.texels; i++) {
    const [x, y, z] = charts.points.slice(i * 3) as unknown as [number, number, number]
    if (charts.covered[i] && where([x, -z, y], [...charts.normals.slice(i * 3, i * 3 + 3)])) found.push(light[i * 3 + 1]!)
  }
  return found
}
const most = (list: number[]) => (expect(list.length).toBeGreaterThan(0), Math.max(...list))

describe('two rooms', () => {
  /** Bright room with the openings on one side, a closed one on the other side of a thin wall at `x`. */
  const rooms = (x: number, staerke: number) => (h: any) => {
    h.geschosse[0].treppen = []
    h.geschosse[0].oeffnungen = [{ id: 'fenster', wand: 'eg-s', art: 'fenster', abstand: 7, breite: 2, bruestung: 0.5, hoehe: 1.8 }]
    h.geschosse[0].waende.push({ id: 'innen', von: [x, 0.15], bis: [x, 7.85], staerke })
  }
  // The last one below another storey without that wall: its ceiling is a slab, not a roof.
  it.each([[5, 0.115, true], [5.05, 0.115, true], [5.1, 0.1, true], [4.97, 0.175, true], [5.03, 0.24, true], [5.05, 0.115, false]])('the closed one stays dark right up to a wall at %f m, %f m thick, single storey: %s', async (x, staerke, single) => {
    const { charts, map } = await lit({ house: rooms(x, staerke), single }, { position: { altitude: 35, azimuth: 180 }, rounds: [8, 8, 8] })
    const room = (from: number, to: number) => ([a, b, c]: number[]) => a! > from && a! < to && b! > 0.299 && b! < 7.701 && c! > 99.99 && c! < 102.71
    const closed = room(0.299, x - staerke / 2 + 1e-3)
    expect(most(values(charts, map.source, room(x + staerke / 2 - 1e-3, 9.701)))).toBeGreaterThan(10)
    expect(most(values(charts, map.source, closed))).toBe(0)
    // Between two points the picture blends them: no surface may reach from the closed room into the bright one.
    for (const c of charts.charts.slice(0, -1)) {
      const list = Array.from({ length: c.columns * c.rows }, (_, i) => c.first + i).filter((i) => charts.covered[i])
      const place = (i: number) => [charts.points[i * 3]!, -charts.points[i * 3 + 2]!, charts.points[i * 3 + 1]!]
      const dark = list.filter((i) => closed(place(i)))
      if (dark.length) expect(dark).toHaveLength(list.length)
    }
  })
})

describe('window', () => {
  it('lets 80 % through as it is built', async () => {
    const only = (h: any) => {
      h.geschosse[0].treppen = []
      h.geschosse[0].oeffnungen = [{ id: 'fenster', wand: 'eg-s', art: 'fenster', abstand: 2, breite: 6, bruestung: 0.5, hoehe: 1.8 }]
    }
    const { world, built, soil } = build({ house: only, single: true })
    expect(built.glass).toHaveLength(1)
    const light = () => {
      const charts = chartsOf(built.group, 0.5, soil)
      const bake = new Bake(charts, outsideOf({ kind: 'bewoelkt', position: null, ground: 0.2, pits: world.pits }))
      const all = bake.gather(new Float32Array(charts.texels * 3), bake.solid(0, charts.texels), 0, charts.texels, 256, 0)
      return values(charts, all, ([x, y, z]) => x! > 3 && x! < 7 && y! > 1 && y! < 4 && z! > 100 && z! < 100.01).reduce((a, b) => a + b, 0)
    }
    const glazed = light()
    expect(glazed).toBeGreaterThan(1)
    for (const pane of built.glass) pane.removeFromParent()
    expect(glazed / light()).toBeCloseTo(0.8, 2)
  })
})

/** Direct sun on level ground at a place. */
const sunAt = (charts: Charts, bake: Bake, [x, y]: Vec2) => {
  const soil = charts.charts.at(-1)!
  const sun = bake.sun(soil.first, charts.texels)
  const column = Math.round(((x - soil.origin[0]) / soil.width) * (soil.columns - 1))
  const row = Math.round(((y + soil.origin[2]) / soil.height) * (soil.rows - 1))
  return sun[row * soil.columns + column]!
}

describe('things around', () => {
  const south: SunPosition = { altitude: 30, azimuth: 180 }
  const shade = async (change: Change, p: Vec2) => {
    const { charts, bake, built } = await lit({ house: null, ...change }, { position: south, size: 1, rounds: [] })
    return { sun: sunAt(charts, bake, p), built, charts }
  }
  // North of a building between y = 10 and 14, 6 m high: at 30° its shadow is about 10 m long.
  const neighbour = (hoehe_m: number | null) => (p: any) => (p.nachbargebaeude = [{ name: 'Nachbar', grundriss: [[4, 10], [10, 10], [10, 14], [4, 14]], hoehe_m }])
  it('neighbours cast shadows, but not those of unknown height', async () => {
    const [none, known, unknown] = await Promise.all([undefined, neighbour(6), neighbour(null)].map((plot) => shade(plot ? { plot } : {}, [7, 18])))
    expect(none!.sun).toBeGreaterThan(10)
    expect(known!.sun).toBe(0)
    expect(unknown!.sun).toBeCloseTo(none!.sun, 5)
  })
  it('neighbours with a look of their own as well, whichever way their outline turns', async () => {
    const around = { gebaeude: [{ name: 'Nachbar', farbe: '#336699', dach: { form: 'satteldach', traufe: 4, first_kante: 1 } }] }
    for (const turn of [false, true]) {
      const plot = (p: any) => {
        neighbour(6)(p)
        if (turn) p.nachbargebaeude[0].grundriss.reverse()
      }
      const { sun, charts } = await shade({ plot, around }, [7, 18])
      expect(sun).toBe(0)
      // Every wall faces outwards, away from the middle at 7, 12.
      const walls = charts.charts.slice(0, -1).filter((c) => Math.abs(c.normal[1]) < 0.01 && c.height > 2)
      expect(walls.length).toBeGreaterThanOrEqual(4)
      for (const c of walls) {
        const middle = c.origin.map((v, i) => v + (c.u[i]! * c.width + c.v[i]! * c.height) / 2)
        expect(c.normal[0] * (middle[0]! - 7) + c.normal[2] * (middle[2]! + 12)).toBeGreaterThan(0)
      }
    }
  })
  it('hills cast shadows', async () => {
    const hill = (p: any) => (p.gelaende_hoehenpunkte = [[-30, -30, 100], [60, -30, 100], [-30, 60, 100], [60, 60, 100], [-30, 10, 108], [60, 10, 108], [-30, 5, 100], [60, 5, 100], [-30, 15, 100], [60, 15, 100]])
    expect((await shade({ plot: hill }, [7, 18])).sun).toBe(0)
    expect((await shade({ plot: hill }, [7, 45])).sun).toBeGreaterThan(10)
  })
  it('fences and trees with leaves cast shadows, bare trees and thin fences with an image hardly', async () => {
    const at: Vec2 = [7, 18]
    const tree = (art: string) => ({ around: { baeume: [{ id: 'b', ort: [7, 12], hoehe: 8, breite: 6, art }] } })
    const fence = (more: object) => ({ around: { texturen: [{ id: 't', bild: 't.png', breite: 1, hoehe: 1 }], zaeune: [{ id: 'z', verlauf: [[0, 15], [20, 15]], hoehe: 3, ...more }] } })
    for (const change of [tree('laub'), tree('nadel'), fence({}), fence({ staerke: 0.2, textur: 't' })]) expect((await shade(change, at)).sun).toBe(0)
    for (const change of [tree('kahl'), fence({ textur: 't' })]) expect((await shade(change, at)).sun).toBeGreaterThan(10)
  })
  it('things in the open have one place in the light map, and no points of their own', async () => {
    const { built, charts } = await shade({ around: { baeume: [{ id: 'b', ort: [7, 12], hoehe: 8, breite: 6, art: 'laub', farbe: '#ff0000' }] } }, [7, 18])
    // The ground alone.
    expect(charts.charts).toHaveLength(1)
    expect(charts.open).toEqual([[1, 0, 0]])
    built.group.traverse((part) => {
      if (!(part instanceof THREE.Mesh) || part.userData.open !== true) return
      const uv = part.geometry.getAttribute('uv1')
      expect(uv.count).toBe(part.geometry.getAttribute('position').count)
      expect([uv.getX(0) * charts.width, uv.getY(uv.count - 1) * charts.height]).toEqual([charts.openAt.x + 1, charts.openAt.y + 1].map((v) => expect.closeTo(v, 2)))
    })
  })
  it('switch their shadows in the picture the same way', () => {
    const { built } = build({ plot: (p) => (p.nachbargebaeude = [{ name: 'A', grundriss: [[20, 0], [24, 0], [24, 4]], hoehe_m: 5 }, { name: 'B', grundriss: [[30, 0], [34, 0], [34, 4]], hoehe_m: null }]) })
    const casts = (part: THREE.Object3D) => part.castShadow
    expect(built.grounds.map(casts)).toEqual([true])
    expect(built.glass.map(casts)).toEqual([false])
    const see = built.group.children.flatMap((c) => c.children).filter((c) => c instanceof THREE.Mesh && c.userData.texel === 1)
    expect(see.map(casts)).toEqual([true, false])
  })
  it('cast shadows from both sides in every part of the house, or the sun shines through the joint below the roof', () => {
    const { built } = build({})
    const parts: THREE.Mesh[] = []
    // Only parts of the house carry the mark `unlit`.
    built.group.traverse((part) => void (part instanceof THREE.Mesh && part.castShadow && part.userData.unlit === false && parts.push(part)))
    expect(parts.length).toBeGreaterThan(5)
    expect(parts.flatMap((part) => [part.material].flat()).filter((m) => m.shadowSide !== THREE.DoubleSide)).toEqual([])
  })
})

it('takes the largest plot with a limited number of points', () => {
  const { soil } = build({ house: null, plot: (p) => (p.gelaende_hoehenpunkte = [[-1000, -1000, 0], [1000, -1000, 0], [0, 1000, 0]]) })
  expect(Math.max(soil.columns, soil.rows)).toBeLessThanOrEqual(101)
})

describe('lamps', () => {
  const raeume = [{ id: 'bad', name: 'Bad', umriss: [[0.3, 0.3], [4.3, 0.3], [4.3, 4.3], [0.3, 4.3]] }]
  const lampen = [
    { id: 'steh', name: 'S', art: 'stehlampe', ort: [8, 3], lumen: 800, breite: 0.4, hoehe: 1.5 },
    { id: 'wand', name: 'W', art: 'wand', ort: [9.7, 5], lumen: 400, drehung: -90, unterkante: 1.6, breite: 0.3 },
  ]
  const boxes = (group: THREE.Object3D) => {
    const found: Record<string, number[]> = {}
    group.traverse((part) => {
      if (!(part instanceof THREE.Mesh) || !part.userData.lamp) return
      expect(part.castShadow && part.receiveShadow).toBe(true)
      const { min, max } = new THREE.Box3().setFromObject(part, true)
      found[`${part.userData.lamp.id}${part.userData.lamp.shines ? '' : ' foot'}${part.userData.lamp.assumed ? ' assumed' : ''}`] = [min.x, max.x, -max.z, -min.z, min.y, max.y].map((v) => Math.round(v * 100) / 100)
    })
    return found
  }
  it('stand and hang where the project says, and in rooms without one', () => {
    const { built } = build({ house: (h) => Object.assign(h.geschosse[0], { raeume, lampen }) })
    // x, y and height from and to; the ground floor lies at 100 m, its ceiling at 102.7 m.
    expect(boxes(built.group)).toEqual({
      steh: [7.8, 8.2, 2.8, 3.2, 101.2, 101.5], 'steh foot': [7.86, 8.14, 2.86, 3.14, 100, 101.2],
      wand: [9.58, 9.7, 4.85, 5.15, 101.6, 101.85], 'bad assumed': [2.1, 2.5, 2.1, 2.5, 102.6, 102.7],
    })
  })
  const meshes = (group: THREE.Object3D) => {
    const found: THREE.Mesh<THREE.BufferGeometry, THREE.MeshStandardMaterial>[] = []
    group.traverse((part) => void (part instanceof THREE.Mesh && part.userData.lamp && found.push(part)))
    return found
  }
  it('are round with a light shade and a dark foot, on the wall a turned box', () => {
    const { built } = build({ house: (h) => Object.assign(h.geschosse[0], { lampen: [lampen[0], { ...lampen[1], ort: [5, 4], drehung: 30, breite: 0.4 }] }) })
    const [shade, foot, box] = meshes(built.group) as [THREE.Mesh<any, any>, THREE.Mesh<any, any>, THREE.Mesh<any, any>]
    expect([shade.material.color.g > 0.8, foot.material.color.g < 0.2, box.material.color.g]).toEqual([true, true, shade.material.color.g])
    const points = (part: THREE.Mesh) => {
      const at = part.geometry.getAttribute('position')
      return Array.from({ length: at.count }, (_, i) => part.localToWorld(new THREE.Vector3().fromBufferAttribute(at, i))).map(({ x, z }): Vec2 => [x, -z])
    }
    expect(new Set(points(box).map((p) => p.map((v) => v.toFixed(3)).join())).size).toBe(4)
    expect(points(shade).length).toBeGreaterThan(24)
    // Its front left corner, see kern/lamps.test.ts.
    expect(Math.min(...points(box).map(([x, y]) => Math.hypot(x - 4.88679, y - 3.79608)))).toBeLessThan(1e-4)
  })
  it('have surfaces of their own in the light map, so that they hold back light', () => {
    const surfaces = (own: object[]) => {
      const { built, soil } = build({ single: true, house: (h) => Object.assign(h.geschosse[0], { lampen: own, treppen: [] }) })
      return { parts: meshes(built.group).length, charts: chartsOf(built.group, 0.5, soil).charts.length }
    }
    const [without, wall] = [surfaces([]), surfaces([lampen[1]!])]
    expect(wall).toEqual({ parts: 1, charts: without.charts + 6 })
    expect(surfaces(lampen).parts).toBe(3)
  })
  it('shine in the picture as their lumens and size demand, each in its own colour, once they are switched on', () => {
    const { built } = build({ house: (h) => Object.assign(h.geschosse[0], { raeume, lampen: [lampen[0], { ...lampen[1], kelvin: 6500 }] }) })
    const [shade, foot, wall] = meshes(built.group)
    expect(shade!.material.emissiveIntensity).toBe(0)
    lightLamps(built.group, true)
    // 0.8 klm from a cylinder of 0.4 m × 0.3 m, open at both ends.
    expect(shade!.material.emissiveIntensity).toBeCloseTo(0.8 / (Math.PI * 0.4 * 0.3 + 2 * Math.PI * 0.04) / Math.PI, 5)
    expect(foot!.material.emissive.getHex()).toBe(0)
    const [warm, white] = [shade!.material.emissive, wall!.material.emissive]
    expect(warm.r / warm.b).toBeGreaterThan(2)
    expect(white.r / white.b).toBeCloseTo(1, 1)
    lightLamps(built.group, false)
    expect(meshes(built.group).every((m) => m.material.emissiveIntensity === 0 || m.material.emissive.getHex() === 0)).toBe(true)
  })
  it('light the house from where they stand, also when it is turned on its plot', () => {
    const { built } = build({ house: (h) => { Object.assign(h.geschosse[0], { raeume, lampen }); h.lage.drehung = 30 } })
    const glows = glowsOf(built.group)
    expect(glows.map((g) => g.klm)).toEqual([0.8, 0.4, expect.closeTo(0.15 * 16, 6)])
    const shining = meshes(built.group).filter((m) => m.userData.lamp.shines)
    glows.forEach((g, i) => expect(new THREE.Box3().setFromObject(shining[i]!, true).getCenter(new THREE.Vector3()).distanceTo(new THREE.Vector3(...g.at))).toBeLessThan(1e-3))
    // The wall lamp hangs on an eastern wall: its front looks to the west of the house.
    expect(glows[1]!.front).toEqual([-Math.cos(Math.PI / 6), 0, Math.sin(Math.PI / 6)].map((v) => expect.closeTo(v, 6)))
  })
  it('can be pointed at, an assumed one as part of its room', () => {
    const { built } = build({ house: (h) => Object.assign(h.geschosse[0], { raeume, lampen }) })
    expect(new Set(meshes(built.group).map((m) => m.userData.part))).toEqual(new Set(['steh', 'wand', 'bad']))
  })
})

describe('materials and furniture', () => {
  const materialien = [['rot', '#ff0000'], ['gruen', '#00ff00'], ['blau', '#0000ff'], ['gelb', '#ffff00']].map(([id, farbe]) => ({ id, name: id, farbe }))
  /** Colours of the surfaces that face a way and lie at a place, on the test house at x 0 to 10 and y 0 to 8. */
  const colours = (house: (h: any) => void) => {
    const { built } = build({ house: (h) => { h.materialien = materialien; house(h) } })
    const ray = new THREE.Raycaster()
    return (from: number[], to: number[]) => {
      const [a, b] = [from, to].map(([x, y, z]) => new THREE.Vector3(x, z, -y!)) as [THREE.Vector3, THREE.Vector3]
      ray.set(a, b.sub(a).normalize())
      const hits = ray.intersectObject(built.group, true)
      // Two surfaces in the same place would flicker.
      const first = hits.filter((h) => h.distance < hits[0]!.distance + 1e-4)
      return [...new Set(first.map((h) => ((h.object as THREE.Mesh).material as THREE.MeshStandardMaterial).color.getHexString()))].join()
    }
  }
  it('of walls also cover the corners of the house, and free ends', () => {
    const at = colours((h) => {
      for (const wall of h.geschosse[0].waende) Object.assign(wall, { material: 'gelb', material_rechts: 'rot' })
      h.geschosse[0].waende.push({ id: 'frei', von: [8, 3], bis: [8, 5], staerke: 0.3, material: 'gruen' })
    })
    for (const [x, y] of [[0.1, 0], [9.9, 0], [0.1, 8], [9.9, 8]] as const) expect(at([x, y ? 11 : -3, 101], [x, y, 101]), `${x} ${y}`).toBe('ff0000')
    for (const [x, y] of [[0, 0.1], [0, 7.9], [10, 0.1], [10, 7.9]] as const) expect(at([x ? 13 : -3, y, 101], [x, y, 101]), `${x} ${y}`).toBe('ff0000')
    expect(at([8, 1, 101], [8, 3, 101])).toBe('00ff00')
  })
  it.each([['opening at the corner', { abstand: 0, breite: 1 }], ['opening that nearly reaches it', { abstand: 0.1, breite: 1 }], ['opening further away', { abstand: 0.2, breite: 1 }], ['opening at the other corner', { abstand: 8.7, breite: 1 }]])('leave no hole beside an %s', (_, place) => {
    const { built } = build({ house: (h) => (h.geschosse[0].oeffnungen = [{ id: 'd', wand: 'eg-s', art: 'durchgang', hoehe: 2, ...place }]) })
    // From the south at the ends of the west and the east wall.
    for (const x of [0.17, 0.25, 9.75, 9.83]) {
      const [hit] = new THREE.Raycaster(new THREE.Vector3(x, 101, 3), new THREE.Vector3(0, 0, -1)).intersectObject(built.group, true)
      expect(hit!.distance, String(x)).toBeLessThan(3.31)
    }
  })
  it('keep the end of a wall at a corner that is not square, also when a thinner wall meets there', () => {
    const a = { id: 'a', von: [4, 3], bis: [6, 3], staerke: 0.3, material: 'gruen' }
    const b = { id: 'b', von: [6, 3], bis: [8, 5], staerke: 0.3, material: 'gruen' }
    for (const more of [[], [{ id: 'c', von: [6, 3], bis: [6, 5], staerke: 0.1, material: 'gruen' }]]) {
      const { built } = build({ house: (h) => { h.materialien = materialien; h.geschosse[0].waende.push(a, b, ...more) } })
      const [hit] = new THREE.Raycaster(new THREE.Vector3(9, 101, -2.87), new THREE.Vector3(-1, 0, 0)).intersectObject(built.group, true)
      expect(hit!.point.x).toBeCloseTo(6.15, 3)
    }
  })
  it('lie upright and unmirrored on both sides and at the ends of a wall', () => {
    const { built } = build({ house: (h) => {
      h.materialien = [{ id: 'z', name: 'Z', farbe: '#00ff00', muster: 'fliesen', masse: [1, 1] }]
      h.geschosse[0].waende.push({ id: 'frei', von: [8, 3], bis: [8, 5], staerke: 0.3, material: 'z' })
    } })
    const uv = (from: number[], to: number[]) => {
      const [a, b] = [from, to].map(([x, y, z]) => new THREE.Vector3(x, z, -y!)) as [THREE.Vector3, THREE.Vector3]
      const [hit] = new THREE.Raycaster(a, b.sub(a).normalize()).intersectObject(built.group, true)
      expect(((hit!.object as THREE.Mesh).material as THREE.MeshStandardMaterial).color.getHexString()).toBe('00ff00')
      return hit!.uv!
    }
    /** What one metre to the right and one metre up change in the picture. */
    const steps = (from: number[], to: number[], right: number[]) => {
      const shift = (p: number[], by: number[], length: number) => p.map((v, i) => v + by[i]! * length)
      const start = uv(from, to)
      return [[...right, 0], [0, 0, 1]].flatMap((by) => {
        const end = uv(shift(from, by, 0.1), shift(to, by, 0.1))
        return [(end.x - start.x) * 10, (end.y - start.y) * 10].map((v) => Math.round(v * 1000) / 1000 + 0)
      })
    }
    // Seen from the east, the north is on the right; from the west, the south.
    expect(steps([9, 4, 101], [8, 4, 101], [0, 1])).toEqual([1, 0, 0, 1])
    expect(steps([7, 4, 101], [8, 4, 101], [0, -1])).toEqual([1, 0, 0, 1])
    // The ends may be mirrored, but have to stand upright.
    expect(steps([8, 1, 101], [8, 3, 101], [1, 0]).map(Math.abs)).toEqual([1, 0, 0, 1])
  })
  it('of walls lie on the side seen from start to end', () => {
    // The south wall runs from west to east: outside, in the south, is on its right.
    const at = colours((h) => Object.assign(h.geschosse[0].waende[0], { material: 'gelb', material_rechts: 'rot' }))
    expect(at([2, -3, 101], [2, 0, 101])).toBe('ff0000')
    expect(at([2, 3, 101], [2, 0, 101])).toBe('ffff00')
    // The reveal of the door at x = 4.15 has the material of the wall as a whole.
    expect(at([4.8, 0.27, 101], [4, 0.27, 101])).toBe('ffff00')
    // Drawn from east to west, the inside is on its right.
    const turned = colours((h) => {
      Object.assign(h.geschosse[0].waende[0], { von: [9.85, 0.15], bis: [0.15, 0.15], material_links: 'blau', material_rechts: 'rot' })
      h.geschosse[0].oeffnungen = []
    })
    expect(turned([2, -3, 101], [2, 0, 101])).toBe('0000ff')
    expect(turned([2, 3, 101], [2, 0, 101])).toBe('ff0000')
  })
  it('of floors belong to storey and room, that of the roof covers the roof', () => {
    const at = colours((h) => {
      h.geschosse[0].boden = 'gruen'
      h.geschosse[0].raeume = [{ id: 'r', name: 'R', umriss: [[6, 0.3], [9.7, 0.3], [9.7, 7.7], [6, 7.7]], boden: 'blau' }]
      h.dach.material = 'gelb'
    })
    expect(at([2, 2, 102], [2, 2, 100])).toBe('00ff00')
    expect(at([8, 2, 102], [8, 2, 100])).toBe('0000ff')
    expect(at([8, 2, 120], [8, 2, 100])).toBe('ffff00')
    // The edge above the eaves, at y = -0.5.
    expect(at([5, -5, 103.9], [5, 0, 103.9])).toBe('ffff00')
  })
  /** Corners of the triangles in one colour: place in the house (x east, y north, z up) and in the picture in metres. */
  const triangles = (house: (h: any) => void) => {
    // Tiles of 2 × 0.5 m, one to a picture.
    const { built } = build({ house: (h) => { h.materialien = [{ id: 'z', name: 'Z', farbe: '#00ff00', muster: 'fliesen', masse: [2, 0.5] }]; house(h) } })
    const found: { p: THREE.Vector3; uv: THREE.Vector2 }[][] = []
    built.group.traverse((part) => {
      if (!(part instanceof THREE.Mesh) || part.material.map === null || part.material.color?.getHexString() !== '00ff00') return
      const geometry: THREE.BufferGeometry = part.geometry.index ? part.geometry.toNonIndexed() : part.geometry
      const [position, uv] = [geometry.getAttribute('position'), geometry.getAttribute('uv')]
      for (let i = 0; i < position.count; i += 3) {
        found.push([0, 1, 2].map((k) => {
          const { x, y, z } = new THREE.Vector3().fromBufferAttribute(position as THREE.BufferAttribute, i + k).applyMatrix4(part.matrixWorld)
          return { p: new THREE.Vector3(x, -z, y), uv: new THREE.Vector2(uv.getX(i + k) * 2, uv.getY(i + k) * 0.5) }
        }))
      }
    })
    expect(found.length).toBeGreaterThan(1)
    return found
  }
  const trueSize = (found: ReturnType<typeof triangles>) => {
    for (const t of found) for (const [a, b] of [[0, 1], [1, 2], [2, 0]] as const) expect(t[a]!.uv.distanceTo(t[b]!.uv)).toBeCloseTo(t[a]!.p.distanceTo(t[b]!.p), 3)
  }
  it('of floors and walls have the size of the project', () => {
    trueSize(triangles((h) => (h.geschosse[0].boden = 'z')))
    trueSize(triangles((h) => (h.geschosse[0].waende[0].material = 'z')))
  })
  it.each([['satteldach', 'x'], ['satteldach', 'y'], ['walmdach', 'x'], ['flachdach', 'x']])('of a %s along %s run along the eaves and up the slope, in true size', (form, firstrichtung) => {
    const found = triangles((h) => Object.assign(h.dach, { form, firstrichtung, material: 'z', neigung: form === 'flachdach' ? 0 : 30 }))
    trueSize(found)
    // Up the slope, 1 m of the picture climbs half a metre at 30°; along the eaves nothing.
    // Seen from outside, the picture is not mirrored: it turns the same way as the triangle seen against its normal.
    for (const [a, b, c] of found as [any, any, any][]) {
      const normal = b.p.clone().sub(a.p).cross(c.p.clone().sub(a.p))
      expect(normal.z).toBeGreaterThan(0)
      expect(b.uv.clone().sub(a.uv).cross(c.uv.clone().sub(a.uv))).toBeGreaterThan(0)
    }
    if (form !== 'flachdach') for (const t of found) for (const c of t) expect(c.p.z - t[0]!.p.z).toBeCloseTo((c.uv.y - t[0]!.uv.y) / 2, 3)
  })
  it('furniture turns counterclockwise, with its back at +y before', () => {
    const at = colours((h) => (h.geschosse[0].moebel = [
      { id: 'a', name: 'A', art: 'sofa', ort: [8, 5], breite: 2, tiefe: 1, hoehe: 1, drehung: 90, material: 'rot' },
      { id: 'b', name: 'B', art: 'block', ort: [8, 2], breite: 2, tiefe: 0.2, hoehe: 1, drehung: 30, material: 'blau' },
    ]))
    // 0.8 m above the floor only the back is left: in the west after 90°.
    expect(at([7.55, 7, 100.8], [7.55, 5, 100.8])).toBe('ff0000')
    expect(at([8.45, 7, 100.8], [8.45, 5, 100.8])).not.toBe('ff0000')
    // The right end goes up to the north.
    const [c, s] = [Math.cos(Math.PI / 6) * 0.9, Math.sin(Math.PI / 6) * 0.9]
    expect(at([8 + c, 2 + s, 102], [8 + c, 2 + s, 100])).toBe('0000ff')
    expect(at([8 + c, 2 - s, 102], [8 + c, 2 - s, 100])).not.toBe('0000ff')
  })
  it('furniture stands on its own storey, or hangs above it', () => {
    const { built } = build({ house: (h) => {
      h.materialien = materialien
      h.geschosse[1].moebel = [{ id: 'a', name: 'A', art: 'block', ort: [8, 4], breite: 1, tiefe: 1, hoehe: 0.7, unterkante: 0.4, material: 'rot' }]
    } })
    const box = new THREE.Box3()
    built.group.traverse((part) => {
      if (part instanceof THREE.Mesh && part.material.color?.getHexString() === 'ff0000') box.expandByObject(part)
    })
    // The attic is at 103 m.
    expect([box.min.y, box.max.y]).toEqual([expect.closeTo(103.4, 6), expect.closeTo(104.1, 6)])
  })
  it('furniture stands where it should, turned, with its colour, and shades the room', async () => {
    const block = { id: 'm', name: 'M', art: 'block', ort: [8, 4], breite: 2, tiefe: 0.4, hoehe: 1, drehung: 90, material: 'rot' }
    const at = colours((h) => (h.geschosse[0].moebel = [block]))
    expect(at([8, 4.9, 102], [8, 4.9, 100])).toBe('ff0000')
    expect(at([8.9, 4, 102], [8.9, 4, 100])).not.toBe('ff0000')
    // A cupboard right in front of the window.
    const south = { position: { altitude: 35, azimuth: 180 }, size: 0.4, rounds: [32] }
    const room = async (moebel: object[]) => {
      const { charts, map } = await lit({ single: true, house: (h) => { h.materialien = materialien; h.geschosse[0].treppen = []; h.geschosse[0].moebel = moebel } }, south)
      return values(charts, map.source, ([x, y, z]) => x! > 5.5 && x! < 9.5 && y! > 1.5 && y! < 7 && Math.abs(z! - 100) < 0.01).reduce((a, b) => a + b, 0)
    }
    expect(await room([{ ...block, ort: [7.9, 0.6], breite: 3.4, drehung: 0, hoehe: 2.6 }])).toBeLessThan((await room([])) / 3)
  })
})

describe('ground', () => {
  it('reflects the colour of the project', () => {
    const { soil } = build({ house: null, around: { boden: { farbe: '#ff0000' } } })
    expect(soil.albedo).toEqual([1, 0, 0])
  })
  /** A cellar below the test house, with a window to the south from 0.9 m above its floor. */
  const cellar = (h: any) => {
    const eg = h.geschosse[0]
    const waende = eg.waende.map((w: any) => ({ ...w, id: w.id.replace('eg', 'kg') }))
    h.geschosse.unshift({ ...eg, id: 'kg', name: 'Keller', hoehe_ok: -2.8, waende, raeume: [], treppen: [], oeffnungen: [{ id: 'kellerfenster', wand: 'kg-s', art: 'fenster', abstand: 3, breite: 2, bruestung: 0.9, hoehe: 0.9 }] })
  }
  const slope = (rise: number, far = 40) => (p: any) => (p.gelaende_hoehenpunkte = [[-far, -far, 99.8], [far, -far, 99.8], [-far, far, 99.8 + rise], [far, far, 99.8 + rise]])
  it('lets no light into a buried cellar, neither from the sky nor from below', async () => {
    const { charts, map } = await lit({ house: cellar, plot: slope(0, 200) }, { position: { altitude: 40, azimuth: 180 }, size: 0.5, rounds: [256] })
    expect(most(values(charts, map.source, ([x, y, z]) => x! > 0.31 && x! < 9.69 && y! > 0.31 && y! < 7.69 && z! > 97.19 && z! < 99.6))).toBe(0)
  })
  it('is as bright beside a house on a slope as a little further away', async () => {
    const { charts, map } = await lit({ house: cellar, plot: slope(4) }, { size: 0.5, rounds: [256] })
    const soil = charts.charts.at(-1)!
    // Along the middle of the west side, from the wall outwards; without the house's own shadow it would be even.
    const along = Array.from({ length: soil.columns }, (_, c) => soil.first + Math.round((4 + soil.origin[2]) / soil.height * (soil.rows - 1)) * soil.columns + c)
      .filter((i) => charts.points[i * 3]! > -4 && charts.points[i * 3]! < 0.99)
      .map((i) => map.diffuse[i * 3 + 1]!)
    expect(along.length).toBeGreaterThanOrEqual(4)
    along.slice(1).forEach((v, i) => expect(v / along[i]!, along.join()).toBeGreaterThan(0.8))
  })
  it('leaves no dark strip at the foot of the outer walls', async () => {
    const { charts, map, bake } = await lit({ house: cellar, plot: slope(0) }, { size: 0.2, rounds: [96] })
    // The west side of the cellar's wall and the slab reach from below the ground, at 99.8 m, to above it.
    const strip = (from: number, to: number) => values(charts, map.diffuse, ([x, y, z], n) => n[0]! < -0.9 && Math.abs(x!) < 0.05 && y! > 2 && y! < 6 && z! > from && z! < to)
    const mean = (list: number[]) => (expect(list.length).toBeGreaterThan(0), list.reduce((a, b) => a + b, 0) / list.length)
    expect(Math.min(...strip(99.81, 100.3)) / mean(strip(100.3, 101))).toBeGreaterThan(0.75)
    // Points below the ground count as buried, so that they are not mixed into those above it.
    const solid = bake.solid(0, charts.texels)
    const west = (from: number, to: number) => Array.from({ length: charts.texels }, (_, i) => i).filter((i) => {
      const [x, z, y] = [charts.points[i * 3]!, charts.points[i * 3 + 1]!, -charts.points[i * 3 + 2]!]
      return charts.covered[i] && charts.normals[i * 3]! < -0.9 && Math.abs(x) < 0.05 && y > 2 && y < 6 && z > from && z < to
    }).map((i) => solid[i]!)
    const [below, above] = [west(97.5, 99.5), west(99.9, 101)]
    expect([below.length > 0, above.length > 0]).toEqual([true, true])
    expect([Math.min(...below), Math.max(...above)]).toEqual([1, 0])
  })
  it('frees the material of its shadow too', () => {
    const { built } = build({ house: cellar })
    let freed = 0
    built.grounds[0]!.customDepthMaterial!.addEventListener('dispose', () => freed++)
    disposeScene(built)
    expect(freed).toBe(1)
  })
  it('casts its shadow from both sides, with the pits left out', () => {
    const { built } = build({ house: cellar })
    const [ground] = built.grounds
    const material = ground!.material as THREE.MeshStandardMaterial
    expect(material.shadowSide).toBe(THREE.DoubleSide)
    const shaders = [material, ground!.customDepthMaterial!].map((m) => {
      const shader = { vertexShader: THREE.ShaderLib.depth.vertexShader, fragmentShader: THREE.ShaderLib.depth.fragmentShader } as any
      m.onBeforeCompile(shader, null as any)
      return shader.fragmentShader.match(/if \(inside && p\.z > .*\) discard/g)
    })
    expect(shaders[0]).toHaveLength(3)
    expect(shaders[1]).toEqual(shaders[0])
  })
})
