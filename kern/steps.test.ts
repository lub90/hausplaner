import { describe, expect, it } from 'vitest'
import type { Vec2 } from './plane.ts'
import { createGround, stepFaces } from './terrain.ts'
import { testPlot } from './testhouse.ts'
import { parsePlot } from './validate.ts'
import { createWorld } from './walk.ts'

const pit = (change: object = {}) => ({ id: 'grube', umriss: [[0, 0, 97], [10, 0, 97], [10, 10, 98], [0, 10, 98]], ...change })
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

  it('draws every place in exactly one layer, at the height one walks on', () => {
    const inner = { id: 'b', umriss: [[8, 2, 95], [14, 2, 95], [14, 4, 95], [8, 4, 95]] }
    const ground = createGround(plot(pit(), inner, { id: 'c', umriss: [[15, 0, 99], [18, 0, 99], [18, 5, 99]], boeschung: 1 }))!
    const inside = (outline: Vec2[], [x, y]: Vec2) => {
      const xs = outline.map((p) => p[0])
      const ys = outline.map((p) => p[1])
      return x > Math.min(...xs) && x < Math.max(...xs) && y > Math.min(...ys) && y < Math.max(...ys)
    }
    for (const p of [[5, 5], [9, 3], [12, 3], [17, 1], [-5, 5]] as Vec2[]) {
      const shown = ground.layers.filter((l) => (!l.inside || inside(l.inside, p)) && !l.outside.some((o) => inside(o, p)))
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

describe('check of steps', () => {
  it.each<[string, object[], RegExp]>([
    ['no area', [pit({ umriss: [[0, 0, 1], [1, 0, 1], [2, 0, 1]] })], /„grube“ hat keine Fläche/],
    ['the same id twice', [pit(), pit()], /„grube“ kommt mehrfach/],
    ['a corner without height', [pit({ umriss: [[0, 0], [1, 0], [1, 1]] })], /gelaende_stufen\.0\.umriss/],
    ['a negative slope', [pit({ boeschung: -1 })], /boeschung/],
    ['too many', Array.from({ length: 31 }, (_, i) => pit({ id: `s${i}` })), /gelaende_stufen/],
    ['too many corners', [pit({ umriss: Array.from({ length: 51 }, (_, i) => [Math.cos(i / 9), Math.sin(i / 9), 1]) })], /umriss/],
  ])('refuses %s', (_, steps, message) => {
    const result = parse(...steps)
    expect(result.ok ? '' : result.errors.join('\n')).toMatch(message)
  })
  it('accepts as many as allowed', () => expect(parse(...Array.from({ length: 30 }, (_, i) => pit({ id: `s${i}` }))).ok).toBe(true))
})
