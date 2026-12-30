import { describe, expect, it } from 'vitest'
import { houseToWorld, OPEN_WALL_HEIGHT, worldToHouse } from './house.ts'
import { inside, contains, distance, type Vec2 } from './plane.ts'
import { testHouse, testPlot } from './testhouse.ts'
import { parseHouse, parsePlot } from './validate.ts'
import { parseViewpoint, poseFor, type Viewpoint } from './viewpoint.ts'
import { visit } from './visit.ts'
import { createWorld } from './walk.ts'

function world(change: (h: ReturnType<typeof testHouse>, p: ReturnType<typeof testPlot>) => void = () => {}) {
  const [h, p] = [testHouse(), testPlot()]
  h.geschosse[0]!.raeume = [{ id: 'raum', name: 'Raum', umriss: [[0.3, 0.3], [9.7, 0.3], [9.7, 5], [0.3, 5]] }]
  change(h, p)
  const [house, plot] = [parseHouse(JSON.stringify(h)), parsePlot(JSON.stringify(p))]
  if (!house.ok || !plot.ok) throw new Error('test data')
  return createWorld(plot.value, house.value)
}
const read = (text: string): Viewpoint => {
  const result = parseViewpoint(text)
  if (!result.ok) throw new Error(result.errors.join())
  return result.value
}
// Adding zero turns -0 into 0.
const turned = (degrees: number) => (((Math.round(degrees * 1e6) / 1e6) % 360) + 360) % 360 + 0

describe('reading', () => {
  it('knows every kind of place', () => {
    expect(read('aussen=sued')).toEqual({ variant: null, place: { aussen: 'sued' }, compass: null, pitch: null })
    expect(read('variante=mein%20haus&bauteil=wohnen&blick=180&neigung=-10')).toEqual({ variant: 'mein haus', place: { bauteil: 'wohnen' }, compass: 180, pitch: -10 })
    expect(read('geschoss=eg&punkt=3.5,-2').place).toEqual({ geschoss: 'eg', punkt: [3.5, -2] })
    expect(read('punkt=12,8').place).toEqual({ punkt: [12, 8] })
  })

  it.each([
    ['', 'Ort'], ['blick=10', 'Ort'], ['bauteil=', 'Ort'], ['aussen=sued&bauteil=x', 'Ort'], ['geschoss=eg', 'Ort'], ['bauteil=x&punkt=1,2', 'Ort'],
    ['aussen=oben', 'aussen'], ['punkt=1', 'punkt'], ['punkt=1,x', 'punkt'], ['punkt=1,2,3', 'punkt'], ['punkt=,', 'punkt'], ['punkt=1e9,2', 'punkt'],
    ['bauteil=x&blick=361', 'blick'], ['bauteil=x&blick=-1', 'blick'], ['bauteil=x&blick=', 'blick'], ['bauteil=x&blick=NaN', 'blick'], ['bauteil=x&neigung=86', 'neigung'], ['bauteil=x&neigung=-86', 'neigung'],
    ['bauteil=x&farbe=1', 'farbe'], ['bauteil=x&bauteil=y', 'bauteil'], [`bauteil=${'x'.repeat(501)}`, 'bauteil'],
    ['aussen=constructor', 'aussen'], ['aussen=__proto__', 'aussen'], ['punkt=1000.1,0', 'punkt'], ['punkt=0,-1000.1', 'punkt'],
  ])('refuses „%s“', (text, word) => {
    const result = parseViewpoint(text)
    expect(result).toEqual({ ok: false, errors: [expect.stringContaining(word)] })
  })

  it('takes the limits themselves', () => {
    expect(read('bauteil=x&blick=360&neigung=85')).toMatchObject({ compass: 360, pitch: 85 })
    expect(read('bauteil=x&blick=0&neigung=-85')).toMatchObject({ compass: 0, pitch: -85 })
    expect(read('punkt=1000,-1000').place).toEqual({ punkt: [1000, -1000] })
    expect(read(`bauteil=${'x'.repeat(500)}`).place).toEqual({ bauteil: 'x'.repeat(500) })
    expect(read('variante=&bauteil=x').variant).toBeNull()
  })

  it('repeats only the start of an unknown entry', () => {
    const result = parseViewpoint(`${'y'.repeat(200)}=1&bauteil=x`)
    expect(result).toEqual({ ok: false, errors: [expect.stringContaining(`„${'y'.repeat(50)}“`)] })
  })
})

describe('the house from outside', () => {
  const centre: Vec2 = [5, 4]
  // Headings count from east, counterclockwise.
  it.each([
    ['nord', [0, 1], 270], ['ost', [1, 0], 180], ['sued', [0, -1], 90], ['west', [-1, 0], 0], ['nordost', [1, 1], 225], ['suedwest', [-1, -1], 45], ['suedost', [1, -1], 135], ['nordwest', [-1, 1], 315],
  ] as const)('is seen from %s', (aussen, [dx, dy], heading) => {
    const pose = poseFor(world((_, p) => (p.nachbargebaeude = [])), read(`aussen=${aussen}`))!
    expect(turned(pose.heading)).toBeCloseTo(heading)
    expect(Math.sign(Math.round(pose.x - centre[0])) + 0).toBe(dx)
    expect(Math.sign(Math.round(pose.y - centre[1])) + 0).toBe(dy)
    expect(contains([[0, 0], [10, 0], [10, 8], [0, 8]], [pose.x, pose.y])).toBe(false)
    // Far enough to see it whole, and on the ground.
    expect(distance([pose.x, pose.y], centre)).toBeGreaterThan(9)
    expect(pose.feet).toBeCloseTo(99.7)
  })

  it('goes by the compass, however the house is turned', () => {
    const w = world((h) => (h.lage = { bezugspunkt: [5, 5], drehung: 90, ok_eg_nn: 100 }))
    const middle = houseToWorld(w.house!.lage, centre)
    const pose = poseFor(w, read('aussen=sued'))!
    expect(pose.x).toBeCloseTo(middle[0])
    expect(pose.y).toBeLessThan(middle[1])
  })

  it('looks past a neighbour in the way', () => {
    // Its front is 3 m from the house, so only a place in between shows the house.
    const w = world((_, p) => (p.nachbargebaeude = [{ name: 'N', grundriss: [[0, -9], [10, -9], [10, -8], [0, -8]], hoehe_m: 6 }]))
    expect(poseFor(w, read('aussen=sued'))!.y).toBeGreaterThan(-8)
    const close = world((_, p) => (p.nachbargebaeude = [{ name: 'N', grundriss: [[0, -30], [10, -30], [10, -1], [0, -1]], hoehe_m: 6 }]))
    expect(poseFor(close, read('aussen=sued'))).toBeNull()
  })

  it('looks up on a low place and down from a high one', () => {
    const slope = (south: number) => world((_, p) => {
      p.nachbargebaeude = []
      p.gelaende_hoehenpunkte = [[-20, -20, south], [30, -20, south], [30, 30, 100], [-20, 30, 100]]
    })
    expect(poseFor(slope(85), read('aussen=sued'))!.pitch).toBeGreaterThan(poseFor(slope(99), read('aussen=sued'))!.pitch)
    expect(poseFor(slope(99), read('aussen=sued'))!.pitch).toBeGreaterThan(0)
    expect(poseFor(slope(130), read('aussen=sued'))!.pitch).toBeLessThan(0)
  })

  it('has the house in the middle of the picture, from the ground to the ridge', () => {
    const w = world((_, p) => (p.nachbargebaeude = []))
    const pose = poseFor(w, read('aussen=sued'))!
    // Ridge: 4 m knee wall edge + 4 m × tan 30° + roof 0.3 / cos 30° over a floor at 100 m; the ground lies at 99.7 m.
    const up = (height: number, y: number) => (Math.atan2(height - pose.feet - 1.58, y - pose.y) * 180) / Math.PI
    expect(pose.pitch).toBeCloseTo((up(99.7, 0) + up(104 + (4 + 0.6) / Math.sqrt(3), 4)) / 2, 5)
  })

  it('stands 11 m away if it can, and as near as 3.5 m if it must', () => {
    expect(poseFor(world((_, p) => (p.nachbargebaeude = [])), read('aussen=sued'))!.y).toBeCloseTo(-11)
    const wall = (from: number) => world((_, p) => (p.nachbargebaeude = [{ name: 'N', grundriss: [[0, -30], [10, -30], [10, from], [0, from]], hoehe_m: 6 }]))
    expect(poseFor(wall(-4.5), read('aussen=sued'))!.y).toBeCloseTo(-3.5)
  })

  it('takes the next best distance when one is taken', () => {
    // Beside the line of sight, so only the spot itself is taken: the edge is 0.1 m from its middle.
    const beside = (from: number, to: number) => world((_, p) => (p.nachbargebaeude = [{ name: 'N', grundriss: [[5.1, from], [9, from], [9, to], [5.1, to]], hoehe_m: 6 }]))
    expect(poseFor(beside(-11.5, -10.5), read('aussen=sued'))!.y).toBeCloseTo(-13)
    expect(poseFor(beside(-14, -10.5), read('aussen=sued'))!.y).toBeCloseTo(-9)
    expect(poseFor(beside(-14, -8.5), read('aussen=sued'))!.y).toBeCloseTo(-7)
    expect(poseFor(beside(-14, -6.5), read('aussen=sued'))!.y).toBeCloseTo(-5)
  })

  it('takes the walls for the height of a house without a roof', () => {
    const w = world((h, p) => {
      delete h.dach
      p.nachbargebaeude = []
    })
    const pose = poseFor(w, read('aussen=sued'))!
    const up = (height: number, y: number) => (Math.atan2(height - pose.feet - 1.58, y - pose.y) * 180) / Math.PI
    // Upper floor at 103 m, open walls 2.5 m high.
    expect(pose.pitch).toBeCloseTo((up(99.7, 0) + up(103 + OPEN_WALL_HEIGHT, 4)) / 2, 5)
  })

  it('needs a house', () => {
    const { plot } = world()
    expect(poseFor(createWorld(plot, null), read('aussen=sued'))).toBeNull()
    expect(poseFor(createWorld(plot, null), read('punkt=-5,-5'))).toMatchObject({ x: -5, y: -5 })
  })
})

describe('a room', () => {
  const local = (w: ReturnType<typeof world>, pose: { x: number; y: number }) => worldToHouse(w.house!.lage, [pose.x, pose.y])

  it('is seen from a corner towards its middle', () => {
    const w = world()
    const pose = poseFor(w, read('bauteil=raum'))!
    const [x, y] = local(w, pose)
    expect(Math.min(x - 0.3, 9.7 - x)).toBeLessThan(1)
    expect(Math.min(y - 0.3, 5 - y)).toBeLessThan(1)
    const toMiddle = (Math.atan2(2.65 - y, 5 - x) * 180) / Math.PI
    expect(turned(pose.heading)).toBeCloseTo(turned(toMiddle))
    expect(pose.feet).toBeCloseTo(100)
    expect(pose.pitch).toBe(0)
  })

  it('is seen towards a point inside it, also when it is angled and the house is turned', () => {
    const angled: Vec2[] = [[0.3, 0.3], [9.7, 0.3], [9.7, 2], [2, 2], [2, 7.7], [0.3, 7.7]]
    const w = world((h) => {
      h.lage.drehung = 30
      h.geschosse[0]!.treppen = []
      h.geschosse[0]!.raeume![0]!.umriss = angled
    })
    const pose = poseFor(w, read('bauteil=raum'))!
    const [x, y] = local(w, pose)
    const goal = inside(angled)
    expect(contains(angled, goal) && contains(angled, [x, y])).toBe(true)
    expect(turned(pose.heading)).toBeCloseTo(turned((Math.atan2(goal[1] - y, goal[0] - x) * 180) / Math.PI + 30))
  })

  it('is seen from inside, also where the way from a corner to the middle leaves the room', () => {
    // Two arms; from the inner corner of the right one the middle lies across the gap.
    const arms: Vec2[] = [[0.3, 0.3], [9.7, 0.3], [9.7, 7.5], [8.5, 7.5], [8.5, 1.5], [4, 1.5], [4, 3.5], [0.3, 3.5]]
    const w = world((h) => (h.geschosse[0]!.raeume![0]!.umriss = arms))
    expect(contains(arms, local(w, poseFor(w, read('bauteil=raum&blick=170'))!))).toBe(true)
  })

  /** Blocks of this size in all four corners of the room. */
  const corners = (width: number, depth: number) => world((h) => {
    const at = [[0.3 + width / 2, 0.3 + depth / 2], [9.7 - width / 2, 0.3 + depth / 2], [9.7 - width / 2, 5 - depth / 2], [0.3 + width / 2, 5 - depth / 2]]
    h.geschosse[0]!.moebel = at.map((ort, i) => ({ id: `b${i}`, name: 'Block', art: 'block' as const, breite: width, tiefe: depth, hoehe: 2, ort: ort as Vec2 }))
  })

  it('is seen from farther inside when the corners are taken', () => {
    const w = corners(1.6, 1.6)
    const spot = local(w, poseFor(w, read('bauteil=raum'))!)
    expect(Math.min(...[[0.3, 0.3], [9.7, 0.3], [9.7, 5], [0.3, 5]].map((c) => distance(c as Vec2, spot)))).toBeCloseTo(2.4)
  })

  it('is seen from its middle when no corner is left, and not at all when it is full', () => {
    const w = corners(3, 2.1)
    const place = { bauteil: 'raum' }
    expect(visit(w, place)).not.toBeNull()
    expect(poseFor(w, read('bauteil=raum'))).toMatchObject(visit(w, place)!)
    const full = world((h) => (h.geschosse[0]!.moebel = [{ id: 'b', name: 'Block', art: 'block', breite: 9.4, tiefe: 4.7, hoehe: 2, ort: [5, 2.65] }]))
    expect(poseFor(full, read('bauteil=raum'))).toBeNull()
  })

  it('is never seen from below its floor', () => {
    // The left half of the room lies beside the house, where the ground is a metre lower.
    const w = world((h, p) => {
      p.gelaende_hoehenpunkte = p.gelaende_hoehenpunkte.map(([x, y]) => [x, y, 98.5] as [number, number, number])
      h.geschosse[0]!.raeume![0]!.umriss = [[-6, 1], [4, 1], [4, 5], [-6, 5]]
    })
    expect(poseFor(w, read('bauteil=raum&blick=90'))!.feet).toBeCloseTo(100)
  })

  it('is seen from the far side of the direction asked for', () => {
    const w = world((h) => (h.lage.drehung = 90))
    // The house is turned by 90°, so west on the compass is +y in the house.
    const pose = poseFor(w, read('bauteil=raum&blick=270'))!
    expect(turned(pose.heading)).toBeCloseTo(180)
    expect(local(w, pose)[1]).toBeLessThan(1.5)
    const east = poseFor(world(), read('bauteil=raum&blick=90'))!
    expect([turned(east.heading), east.x < 1.5]).toEqual([0, true])
  })

  it('is never seen from above the roof', () => {
    const w = world((h) => (h.geschosse[1]!.raeume = [{ id: 'oben', name: 'Oben', umriss: [[0.3, 0.3], [9.7, 0.3], [9.7, 7.7], [0.3, 7.7]] }]))
    for (const blick of ['', '&blick=0', '&blick=180', '&blick=270']) {
      const [, y] = local(w, poseFor(w, read(`bauteil=oben${blick}`))!)
      // 1.8 m are reached 1.39 m from the eaves.
      expect(Math.min(y, 8 - y)).toBeGreaterThan(1.38)
    }
    expect(poseFor(w, read('geschoss=dg&punkt=5,0.8'))).toBeNull()
    expect(poseFor(w, read('geschoss=dg&punkt=5,2'))).not.toBeNull()
  })

  it('avoids corners taken by furniture', () => {
    const block = { name: 'Block', art: 'block' as const, breite: 3, tiefe: 3, hoehe: 2 }
    const w = world((h) => (h.geschosse[0]!.moebel = [[1.8, 1.8], [1.8, 3.5], [8.2, 1.8]].map((ort, i) => ({ ...block, id: `b${i}`, ort: ort as Vec2 }))))
    const [x, y] = local(w, poseFor(w, read('bauteil=raum'))!)
    expect([x > 8, y > 4]).toEqual([true, true])
  })
})

describe('other places', () => {
  it('leads to a part, or says that there is none', () => {
    expect(poseFor(world(), read('bauteil=tuer'))).not.toBeNull()
    expect(poseFor(world(), read('bauteil=gibtsnicht'))).toBeNull()
    expect(poseFor(world(), read('geschoss=og&punkt=1,1'))).toBeNull()
  })
  it('stands at the place asked for and looks where it is told', () => {
    const pose = poseFor(world(), read('geschoss=eg&punkt=3,2&blick=45&neigung=20'))!
    expect(pose).toMatchObject({ x: 3, y: 2, pitch: 20 })
    expect(turned(pose.heading)).toBeCloseTo(45)
  })
})
