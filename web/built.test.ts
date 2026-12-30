import * as THREE from 'three'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { Vec2 } from '../kern/plane.ts'
import type { SunPosition } from '../kern/sun.ts'
import { testHouse, testPlot } from '../kern/testhouse.ts'
import { parseHouse, parsePlot, parseSurroundings } from '../kern/validate.ts'
import { createWorld } from '../kern/walk.ts'
import { Bake, type LightMap } from './bake.ts'
import { chartsOf, type Charts } from './charts.ts'
import { Looks, TextureStore } from './looks.ts'
import { answer, calculate, outsideOf, type Light } from './rounds.ts'
import { buildScene, disposeScene, soilOf } from './scene.ts'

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
  const built = buildScene(world, surroundings, new Looks(surroundings, {}, new TextureStore()))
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
  it.each([[5, 0.115], [5.05, 0.115], [5.1, 0.1], [4.97, 0.175], [5.03, 0.24]])('the closed one stays dark right up to a wall at %f m, %f m thick', async (x, staerke) => {
    const { charts, map } = await lit({ house: rooms(x, staerke), single: true }, { position: { altitude: 35, azimuth: 180 }, rounds: [8, 8, 8] })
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
})

it('takes the largest plot with a limited number of points', () => {
  const { soil } = build({ house: null, plot: (p) => (p.gelaende_hoehenpunkte = [[-1000, -1000, 0], [1000, -1000, 0], [0, 1000, 0]]) })
  expect(Math.max(soil.columns, soil.rows)).toBeLessThanOrEqual(101)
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
      const [hit] = ray.intersectObject(built.group, true)
      return ((hit!.object as THREE.Mesh).material as THREE.MeshStandardMaterial).color.getHexString()
    }
  }
  it('of walls lie on the side seen from start to end', () => {
    // The south wall runs from west to east: outside, in the south, is on its right.
    const at = colours((h) => Object.assign(h.geschosse[0].waende[0], { material: 'gelb', material_rechts: 'rot' }))
    expect(at([2, -3, 101], [2, 0, 101])).toBe('ff0000')
    expect(at([2, 3, 101], [2, 0, 101])).toBe('ffff00')
    // The reveal of the door at x = 4.15 has the material of the wall as a whole.
    expect(at([4.8, 0.15, 101], [4, 0.15, 101])).not.toBe('ff0000')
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
    const { charts, map } = await lit({ house: cellar, plot: slope(0) }, { size: 0.2, rounds: [96] })
    // The west side of the cellar's wall and the slab reach from below the ground, at 99.8 m, to above it.
    const strip = (from: number, to: number) => values(charts, map.diffuse, ([x, y, z], n) => n[0]! < -0.9 && Math.abs(x!) < 0.05 && y! > 2 && y! < 6 && z! > from && z! < to)
    const mean = (list: number[]) => (expect(list.length).toBeGreaterThan(0), list.reduce((a, b) => a + b, 0) / list.length)
    expect(Math.min(...strip(99.81, 100.3)) / mean(strip(100.3, 101))).toBeGreaterThan(0.75)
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
