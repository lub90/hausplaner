import { describe, expect, it } from 'vitest'
import type { Vec3 } from './plane.ts'
import { snaps, span, type Ray, type Surface } from './measuring.ts'

const near = (p: Vec3) => p.map((v) => expect.closeTo(v, 9))

describe('span', () => {
  it('gives length, horizontal distance and difference in height', () => {
    expect(span([1, 2, 3], [4, 6, 15])).toEqual({ length: 13, across: 5, rise: 12 })
  })
  it('does not depend on the direction', () => {
    expect(span([4, 6, 15], [1, 2, 3])).toEqual({ length: 13, across: 5, rise: 12 })
  })
})

describe('snaps', () => {
  // Looking along x at a wall 4 m away; the viewer stands at 0.
  const ray: Ray = { from: [0, 0, 0], way: [1, 0, 0] }
  const wall: Surface = { point: [4, 0, 0], normal: [-1, 0, 0] }
  const reach = 0.05 // 0.2 m at a distance of 4 m

  it('finds nothing in the middle of a surface', () => {
    expect(snaps(ray, wall, [[[4, 1, -1], [4, 1, 1]]], null, reach)).toEqual([])
  })
  it('takes the nearest place of an edge', () => {
    expect(snaps(ray, wall, [[[4, 0.1, -1], [4, 0.1, 1]]], null, reach)).toEqual([{ kind: 'edge', point: near([4, 0.1, 0]) }])
  })
  it('takes the place that looks nearest on an edge that runs away from the viewer', () => {
    // At x the edge is (0.1, 0.1 (x - 1)) off the ray; seen from 0 that is least at x = 2.
    expect(snaps(ray, wall, [[[1, 0.1, 0], [9, 0.1, 0.8]]], null, 0.08)).toEqual([{ kind: 'edge', point: near([2, 0.1, 0.1]) }])
    expect(snaps(ray, wall, [[[1, 0.1, 0], [9, 0.1, 0.8]]], null, 0.07)).toEqual([])
  })
  it('finds an edge that begins behind the viewer', () => {
    const [first] = snaps(ray, wall, [[[-4, 0.1, 0], [4, 0.1, 0]]], null, reach)
    expect(first).toEqual({ kind: 'corner', point: [4, 0.1, 0] })
    // Beside the ray at (0.1, 0.24 x - 0.76): seen from 0 that is least at x = 3.2215.
    const [behind, ahead]: [Vec3, Vec3] = [[-1, 0.1, -1], [4, 0.1, 0.2]]
    for (const edge of [[behind, ahead], [ahead, behind]] as [Vec3, Vec3][]) {
      expect(snaps(ray, wall, [edge], null, reach)).toEqual([{ kind: 'edge', point: [expect.closeTo(3.2215, 3), expect.closeTo(0.1, 9), expect.closeTo(0.0132, 3)] }])
    }
  })
  it('prefers a corner to its edges', () => {
    const corner: Vec3 = [4, 0.1, 0.1]
    const found = snaps(ray, wall, [[corner, [4, 0.1, 2]], [corner, [4, 2, 0.1]]], null, reach)
    expect(found[0]).toEqual({ kind: 'corner', point: corner })
  })
  it('names each corner once', () => {
    const corner: Vec3 = [4, 0.1, 0.1]
    const found = snaps(ray, wall, [[corner, [4, 0.1, 2]], [corner, [4, 2, 0.1]]], null, reach)
    expect(found.filter((s) => s.kind === 'corner')).toHaveLength(1)
  })
  it('prefers the nearer of two corners', () => {
    const found = snaps(ray, wall, [[[4, 0.15, 0], [4, 0.05, 0]]], null, reach)
    expect(found.map((s) => s.point)).toEqual(expect.arrayContaining([[4, 0.05, 0]]))
    expect(found[0]!.point).toEqual([4, 0.05, 0])
  })
  it('ignores what is behind the viewer', () => {
    expect(snaps(ray, wall, [[[-4, 0.1, 0], [-4, 0.1, 1]]], null, reach)).toEqual([])
  })
  it('goes by the angle: the same distance counts from afar only', () => {
    const at = (x: number) => snaps(ray, { ...wall, point: [x, 0, 0] }, [[[x, 0.1, -1], [x, 0.1, 1]]], null, reach).length
    expect([at(1), at(3)]).toEqual([0, 1])
  })

  it('meets the opposite surface at right angles to the first', () => {
    const start: Surface = { point: [-2, 0.1, 0.05], normal: [1, 0, 0] }
    expect(snaps(ray, wall, [], start, reach)).toEqual([{ kind: 'square', point: near([4, 0.1, 0.05]) }])
  })
  it('meets a slanted surface where the line at right angles crosses it', () => {
    const h = Math.SQRT1_2
    // Up from the floor to a slope that rises with x; the plane goes through 4, 0, 2.
    const start: Surface = { point: [4.1, 0, 0], normal: [0, 0, 1] }
    const slope: Surface = { point: [4, 0, 2], normal: [h, 0, -h] }
    const up: Ray = { from: [4, 0, 1], way: [0, 0, 1] }
    expect(snaps(up, slope, [], start, 0.2)).toEqual([{ kind: 'square', point: near([4.1, 0, 2.1]) }])
  })
  it('finds no right angle behind the first surface, along it, or out of reach', () => {
    const from = (point: Vec3, normal: Vec3) => snaps(ray, wall, [], { point, normal }, reach)
    expect(from([-2, 0, 0], [-1, 0, 0])).toEqual([])
    expect(from([4, 1, 0], [0, -1, 0])).toEqual([])
    expect(from([-2, 0.5, 0], [1, 0, 0])).toEqual([])
  })
  it('finds none on a surface that runs almost along the line', () => {
    const start: Surface = { point: [-2, 0.1, 0], normal: [1, 0, 0] }
    const leaning = (slope: number) => snaps(ray, { point: [4, 0.1, 0], normal: [-slope, Math.sqrt(1 - slope * slope), 0] }, [], start, reach).length
    expect([leaning(0.19), leaning(0.21)]).toEqual([0, 1])
  })
  it('finds no right angle on the first surface itself', () => {
    expect(snaps(ray, wall, [], { point: [4, 0.1, 0], normal: [-1, 0, 0] }, reach)).toEqual([])
  })
  it('puts the right angle before an edge, but a nearer corner before the right angle', () => {
    const start: Surface = { point: [-2, 0.1, 0], normal: [1, 0, 0] }
    expect(snaps(ray, wall, [[[4, 0.02, -1], [4, 0.02, 1]]], start, reach).map((s) => s.kind)).toEqual(['square', 'edge'])
    expect(snaps(ray, wall, [[[4, 0.02, 0], [4, 0.02, 1]]], start, reach)[0]!.kind).toBe('corner')
  })
})
