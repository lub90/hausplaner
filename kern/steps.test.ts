import { describe, expect, it } from 'vitest'
import { hints } from './hints.ts'
import { along, contains, distance, type Vec2 } from './plane.ts'
import { createGround, stepFaces } from './terrain.ts'
import { testHouse, testPlot } from './testhouse.ts'
import { parseHouse, parsePlot } from './validate.ts'
import { createWorld } from './walk.ts'

const pit = (change: object = {}) => ({ id: 'grube', umriss: [[0, 0, 97], [10, 0, 97], [10, 10, 98], [0, 10, 98]], ...change })
const round = (id: string, corners: number) =>
  ({ id, umriss: Array.from({ length: corners }, (_, i) => [5 * Math.cos((i * 2 * Math.PI) / corners), 5 * Math.sin((i * 2 * Math.PI) / corners), 98]) })
const long = (side: number) => ({ id: 'lang', umriss: [[0, 0, 98], [side, 0, 98], [side, side, 98], [0, side, 98]] })
const parse = (...steps: object[]) => parsePlot(JSON.stringify({ ...testPlot(), gelaende_stufen: steps }))
const plot = (...steps: object[]) => {
  const result = parse(...steps)
  if (!result.ok) throw new Error(result.errors.join())
  return result.value
}
const height = (...steps: object[]) => createGround(plot(...steps))!.height

describe('steps in the terrain', () => {
  it('leaves the ground alone without steps', () => expect(height()([5, 5])).toBeCloseTo(99.7))
  it('takes the height from the corners inside and keeps the ground outside', () => {
    const at = height(pit())
    expect(at([5, 5])).toBeCloseTo(97.5)
    expect(at([5, 0.01])).toBeCloseTo(97)
    expect(at([5, -0.01])).toBeCloseTo(99.7)
  })
  it('runs up a slope to the natural ground', () => {
    const at = height(pit({ boeschung: 2 }))
    expect(at([5, 0.01])).toBeCloseTo(97)
    expect(at([5, -1])).toBeCloseTo((97 + 99.7) / 2)
    expect(at([5, -2.01])).toBeCloseTo(99.7)
  })
  it('lets later steps win, and vertical ones over sloped ones', () => {
    const inner = { id: 'b', umriss: [[2, 2, 95], [4, 2, 95], [4, 4, 95], [2, 4, 95]] }
    expect(height(pit(), inner)([3, 3])).toBeCloseTo(95)
    expect(height(inner, pit())([3, 3])).toBeCloseTo(97.3)
    expect(height(inner, pit({ boeschung: 2 }))([3, 3])).toBeCloseTo(95)
  })
  it('lets later slopes run up to earlier ones', () => {
    const a = pit({ umriss: [[0, 0, 97], [10, 0, 97], [10, 10, 97], [0, 10, 97]], boeschung: 2 })
    const b = { id: 'b', umriss: [[6, 2, 95], [14, 2, 95], [14, 8, 95], [6, 8, 95]], boeschung: 2 }
    expect(height(a, b)([8, 5])).toBeCloseTo(95)
    expect(height(b, a)([8, 5])).toBeCloseTo(97)
    // In the slope of the later one, on the floor of the earlier one.
    expect(height(a, b)([5, 5])).toBeCloseTo(96)
    expect(height(b, a)([11, 5])).toBeCloseTo(96)
  })

  it('draws every place in exactly one layer, at the height one walks on', () => {
    const inner = { id: 'b', umriss: [[8, 2, 95], [14, 2, 95], [14, 4, 95], [8, 4, 95]] }
    const ground = createGround(plot(pit(), inner, { id: 'c', umriss: [[15, 0, 99], [18, 0, 99], [18, 5, 99]], boeschung: 1 }, { id: 'd', umriss: [[20, 0, 98], [24, 0, 98], [24, 5, 98]] }))!
    for (const p of [[5, 5], [9, 3], [12, 3], [17, 1], [-5, 5], [23, 1], [21, 4]] as Vec2[]) {
      const shown = ground.layers.filter((l) => (!l.inside || contains(l.inside, p)) && !l.outside.some((o) => contains(o, p)))
      expect(shown).toHaveLength(1)
      expect(shown[0]!.height(p)).toBeCloseTo(ground.height(p))
    }
  })

  it('closes the drop with faces from the lower to the upper ground', () => {
    const [{ id, faces }] = stepFaces(createGround(plot(pit()))!) as [ReturnType<typeof stepFaces>[number]]
    expect(id).toBe('grube')
    const south = faces.filter((f) => f.corners.every((c) => Math.abs(c[1]) < 0.01))
    expect(Math.min(...south.flatMap((f) => f.corners.map((c) => c[0])))).toBeCloseTo(0)
    expect(Math.max(...south.flatMap((f) => f.corners.map((c) => c[0])))).toBeCloseTo(10)
    for (const { corners } of south) expect(corners.map((c) => c[2])).toEqual([97, 97, 99.7, 99.7].map((z) => expect.closeTo(z, 1)))
  })
  it('has no gap where other steps begin along an edge', () => {
    const flat = (id: string, x0: number, y0: number, x1: number, y1: number, z: number) =>
      ({ id, umriss: [[x0, y0, z], [x1, y0, z], [x1, y1, z], [x0, y1, z]] })
    const meeting = [flat('a', 0, 0, 10, 5, 97), flat('b', 3.25, -5, 10, 0, 98)]
    const crossing = [flat('b', 3.25, -5, 10, 1, 98), flat('a', 0, 0, 10, 5, 97)]
    for (const steps of [meeting, meeting.toReversed(), crossing]) {
      const faces = stepFaces(createGround(plot(...steps))!).flatMap((s) => s.faces).filter((f) => f.corners.every((c) => Math.abs(c[1]) < 0.01))
      const at = (x: number) => faces.filter(({ corners: [p, q] }) => Math.min(p![0], q![0]) < x && Math.max(p![0], q![0]) > x)
      for (const [x, top] of [[0.1, 99.7], [3.2, 99.7], [3.3, 98], [9.9, 98]] as const) {
        // One face only: two in the same place would flicker.
        expect(at(x)).toHaveLength(1)
        expect(at(x)[0]!.corners.map((c) => c[2])).toEqual([97, 97, top, top].map((z) => expect.closeTo(z)))
      }
    }
  })
  /** Largest difference between the faces and the ground on both sides of all edges, checked every 5 cm. */
  const worst = (...steps: object[]) => {
    const ground = createGround(plot(...steps))!
    const faces = stepFaces(ground).flatMap((s) => s.faces)
    let error = 0
    for (const { outline } of ground.edges) {
      outline.forEach((a, i) => {
        const b = outline[(i + 1) % outline.length]!
        const length = distance(a, b)
        const n: Vec2 = [(b[1] - a[1]) / length, (a[0] - b[0]) / length]
        // Never exactly where two faces meet.
        for (let s = 0.0437; s < length - 0.04; s += 0.050123) {
          const p = along(a, b, s / length)
          const sides = [1e-5, -1e-5].map((d) => ground.height([p[0] + n[0] * d, p[1] + n[1] * d]))
          const [low, high] = [Math.min(...sides), Math.max(...sides)]
          const here = faces.flatMap(({ corners: [c, d, e, f] }) => {
            const [from, to]: Vec2[] = [[c![0], c![1]], [d![0], d![1]]]
            const size = distance(from!, to!)
            const t = ((p[0] - from![0]) * (to![0] - from![0]) + (p[1] - from![1]) * (to![1] - from![1])) / size ** 2
            if (t < 0 || t > 1 || distance(along(from!, to!, t), p) > 1e-4) return []
            return [[c![2] + (d![2] - c![2]) * t, f![2] + (e![2] - f![2]) * t]]
          })
          if (high - low < 0.03 && here.length === 0) continue
          error = Math.max(error, here.length ? Math.max(...here.map(([l, h]) => Math.max(Math.abs(l! - low), Math.abs(h! - high)))) : Infinity)
        }
      })
    }
    return error
  }
  const strip = (degrees: number, change: object = {}) => {
    const [c, s] = [Math.cos((degrees * Math.PI) / 180), Math.sin((degrees * Math.PI) / 180)]
    const at = (u: number, v: number) => [5 + u * c - v * s, u * s + v * c, 95]
    return { id: 'quer', umriss: [at(-4, -1), at(4, -1), at(4, 1), at(-4, 1)], ...change }
  }
  it.each([10, 30, 45, 60, 90])('follows the ground exactly where another step crosses at %s degrees', (degrees) => {
    expect(worst(pit(), strip(degrees))).toBeLessThan(0.02)
    expect(worst(strip(degrees), pit())).toBeLessThan(0.02)
  })
  it('follows the ground into sharp corners', () =>
    expect(worst(pit({ umriss: [[0, 0, 97], [10, 0, 97], [10, 3, 97]] }))).toBeLessThan(0.02))
  it('follows narrow slopes across an edge', () =>
    expect(worst(pit(), strip(30, { umriss: [[4, -3, 98], [6, -3, 98], [6, 3, 98], [4, 3, 98]], boeschung: 0.2 }))).toBeLessThan(0.15))
  it('gives a common edge to the later step and lets its image run on', () => {
    const flat = (id: string, x0: number, x1: number, z: number) => ({ id, umriss: [[x0, 0, z], [x1, 0, z], [x1, 4, z], [x0, 4, z]] })
    const owner = (...steps: object[]) => stepFaces(createGround(plot(...steps))!)
      .filter((s) => s.faces.some((f) => f.corners.every((c) => Math.abs(c[0] - 5) < 0.01))).map((s) => s.id)
    expect(owner(flat('a', 0, 5, 97), flat('b', 5, 9, 98))).toEqual(['b'])
    expect(owner(flat('b', 5, 9, 98), flat('a', 0, 5, 97))).toEqual(['a'])
    const { faces } = stepFaces(createGround(plot(flat('a', 0, 9, 97), flat('b', 3.25, 5, 98)))!)[0]!
    const south = faces.filter((f) => f.corners.every((c) => Math.abs(c[1]) < 0.01))
    expect(south.length).toBeGreaterThan(5)
    for (const { corners, uv } of south) expect(uv.map((p) => p[0])).toEqual(corners.map((c) => expect.closeTo(c[0])))
  })
  // Corners rounded to millimetres leave gaps like these.
  it.each([0.00001, 0.0005, 0.00099])('takes edges %d m apart as one, without a wall up to the natural ground between them', (gap) => {
    const flat = (id: string, x0: number, x1: number, z: number) => ({ id, umriss: [[x0, 0, z], [x1, 0, z], [x1, 4, z], [x0, 4, z]] })
    const between = (...steps: object[]) => stepFaces(createGround(plot(...steps))!).flatMap((s) => s.faces)
      .filter((f) => f.corners.every((c) => Math.abs(c[0] - 5) < 0.01)).flatMap((f) => f.corners.map((c) => c[2]))
    const [a, b, level] = [flat('a', 0, 5, 97), flat('b', 5 + gap, 9, 98), flat('c', 5 + gap, 9, 97)]
    for (const heights of [between(a, b), between(b, a)]) expect([Math.min(...heights), Math.max(...heights)]).toEqual([expect.closeTo(97), expect.closeTo(98)])
    expect([...between(a, level), ...between(level, a)]).toEqual([])
  })
  it('has a corner exactly where a slope begins beside an edge', () => {
    const { faces } = stepFaces(createGround(plot(pit(), { id: 'hang', umriss: [[4.2, -3, 98], [6.3, -3, 98], [6.3, 3, 98], [4.2, 3, 98]], boeschung: 4 }))!)[0]!
    const south = faces.flatMap((f) => f.corners).filter((c) => Math.abs(c[1]) < 0.01)
    for (const x of [4.2, 6.3]) expect(Math.max(...south.filter((c) => Math.abs(c[0] - x) < 1e-6).map((c) => c[2]))).toBeCloseTo(98)
  })
  it('lets the image run on around corners, and up from the height 0', () => {
    const { faces } = stepFaces(createGround(plot(pit()))!)[0]!
    expect(faces[0]!.uv).toEqual([[0, 97], [0.5, 97], [0.5, 99.7], [0, 99.7]].map((p) => p.map((v) => expect.closeTo(v))))
    const east = faces.filter((f) => f.corners.every((c) => Math.abs(c[0] - 10) < 0.01))
    expect(Math.min(...east.flatMap((f) => f.uv.map((p) => p[0])))).toBeCloseTo(10)
    expect(Math.max(...east.flatMap((f) => f.uv.map((p) => p[0])))).toBeCloseTo(20)
  })
  it('keeps the thin end of a drop that begins at nothing', () => {
    const ramp = pit({ umriss: [[0, 0, 99.7], [10, 0, 97.7], [10, 10, 97.7], [0, 10, 99.7]] })
    const south = stepFaces(createGround(plot(ramp))!)[0]!.faces.filter((f) => f.corners.every((c) => Math.abs(c[1]) < 0.01))
    expect(Math.min(...south.flatMap((f) => f.corners.map((c) => c[0])))).toBeCloseTo(0)
  })
  it('works the same for an outline that runs clockwise', () => {
    const [{ faces }] = stepFaces(createGround(plot(pit({ umriss: pit().umriss.toReversed() })))!) as [ReturnType<typeof stepFaces>[number]]
    expect(faces.length).toBeGreaterThan(0)
    for (const { corners } of faces) expect(corners[2]![2] - corners[1]![2]).toBeGreaterThan(1.6)
  })
  it('has no faces at slopes, nor where the heights meet', () => {
    expect(stepFaces(createGround(plot(pit({ boeschung: 2 })))!)).toEqual([])
    const level = pit({ umriss: [[0, 0, 99.7], [10, 0, 99.7], [10, 10, 97], [0, 10, 97]] })
    const south = stepFaces(createGround(plot(level))!)[0]!.faces.filter((f) => f.corners.every((c) => Math.abs(c[1]) < 0.01))
    expect(south).toEqual([])
  })

  it('stops a walker from below, not from above', () => {
    const world = createWorld(plot(pit()), null)
    const down = world.move({ x: 5, y: -1, feet: 99.7 }, [0, 3])
    expect(down).toMatchObject({ y: expect.closeTo(2), feet: expect.closeTo(97.2) })
    expect(world.move(down, [0, -4]).y).toBeGreaterThanOrEqual(-0.001)
  })
})

describe('use of the ground', () => {
  it('lets a walker climb a low step', () => {
    const low = pit({ umriss: [[0, 0, 99.2], [10, 0, 99.2], [10, 10, 99.2], [0, 10, 99.2]] })
    expect(createWorld(plot(low), null).move({ x: 5, y: 2, feet: 99.2 }, [0, -4])).toMatchObject({ y: expect.closeTo(-2), feet: expect.closeTo(99.7) })
  })
  it('counts for the heights of neighbours', () => {
    const under = { id: 'a', umriss: [[19, -1, 97], [22, -1, 97], [22, 6, 97], [19, 6, 97]] }
    const [n] = createWorld(plot(under), null).neighbours
    expect(n).toMatchObject({ base: expect.closeTo(97), ground: expect.closeTo(99.7) })
    const all = { id: 'a', umriss: [[19, -1, 97], [26, -1, 97], [26, 6, 97], [19, 6, 97]] }
    expect(createWorld(plot(all), null).neighbours[0]).toMatchObject({ ground: expect.closeTo(97), top: expect.closeTo(100) })
  })
  it('counts for hints', () => {
    const house = parseHouse(JSON.stringify(testHouse()))
    if (!house.ok) throw new Error('invalid')
    const before = { id: 'a', umriss: [[2, -4, 98], [8, -4, 98], [8, 0.1, 98], [2, 0.1, 98]] }
    const found = (...steps: object[]) => hints(createWorld(plot(...steps), house.value)).filter((h) => h.includes('„tuer“'))
    expect(found()).toEqual([])
    expect(found(before)).toEqual([expect.stringMatching(/2,00 m unter/)])
  })
})

describe('check of steps', () => {
  it.each<[string, object[], RegExp]>([
    ['no area', [pit({ umriss: [[0, 0, 1], [1, 0, 1], [2, 0, 1]] })], /„grube“ hat keine Fläche/],
    ['the same id twice', [pit(), pit()], /„grube“ kommt mehrfach/],
    ['a corner without height', [pit({ umriss: [[0, 0], [1, 0], [1, 1]] })], /gelaende_stufen\.0\.umriss/],
    ['a negative slope', [pit({ boeschung: -1 })], /boeschung/],
    ['too many', Array.from({ length: 21 }, (_, i) => pit({ id: `s${i}` })), /gelaende_stufen/],
    ['too many corners', [pit({ umriss: Array.from({ length: 51 }, (_, i) => [Math.cos(i / 9), Math.sin(i / 9), 1]) })], /umriss/],
    ['too many corners together', Array.from({ length: 5 }, (_, i) => round(`s${i}`, i < 4 ? 50 : 3)), /200 Ecken/],
    ['too long edges', [long(501)], /2000 m/],
  ])('refuses %s', (_, steps, message) => {
    const result = parse(...steps)
    expect(result.ok ? '' : result.errors.join('\n')).toMatch(message)
  })
  it.each<[string, object[]]>([
    ['20 steps', Array.from({ length: 20 }, (_, i) => pit({ id: `s${i}` }))],
    ['200 corners', Array.from({ length: 4 }, (_, i) => round(`s${i}`, 50))],
    ['2000 m of edges', [long(499)]],
    ['longer slopes', [{ ...long(501), boeschung: 1 }]],
  ])('accepts %s', (_, steps) => expect(parse(...steps)).toMatchObject({ ok: true }))
})
