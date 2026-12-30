import { expect, it } from 'vitest'
import { createTerrain } from './terrain.ts'
import type { Vec3 } from './plane.ts'

// Plane z = 100 + 0.1 x + 0.2 y
const plane: Vec3[] = [[0, 0, 100], [10, 0, 101], [10, 10, 103], [0, 10, 102], [4, 6, 101.6]]

it('is linear between the points', () => {
  const height = createTerrain(plane)!
  for (const [x, y] of [[0, 0], [5, 5], [2.5, 7.1], [9.9, 0.1], [4, 6]] as const) {
    expect(height([x, y])).toBeCloseTo(100 + 0.1 * x + 0.2 * y, 6)
  }
})

it('keeps the edge height outside the points', () => {
  const height = createTerrain(plane)!
  expect(height([-5, 5])).toBeCloseTo(101)
  expect(height([20, 20])).toBeCloseTo(103)
})

it('needs points that span an area', () => {
  expect(createTerrain([[0, 0, 1], [1, 1, 1], [2, 2, 1]])).toBeNull()
})
