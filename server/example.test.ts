import { join } from 'node:path'
import { expect, it } from 'vitest'
import { hints } from '../kern/hints.ts'
import { houseToWorld } from '../kern/house.ts'
import type { Vec2 } from '../kern/plane.ts'
import { createWorld, startPose } from '../kern/walk.ts'
import { ProjectStore } from './load.ts'

it('lets a visitor walk through the example house', async () => {
  const store = new ProjectStore(join(import.meta.dirname, '..', 'beispiele', 'musterhaus'))
  await store.reload()
  const { plot, surroundings, variants, problems, warnings } = store.state
  expect({ problems, warnings }).toEqual({ problems: [], warnings: [] })
  expect(surroundings).not.toBeNull()

  const house = variants[0]!.house!
  const world = createWorld(plot!, house)
  expect(hints(world)).toEqual([])
  let at = world.settle(startPose(world))
  const walkTo = (local: Vec2) => {
    const [x, y] = houseToWorld(house.lage, local)
    for (let i = 0; i < 400; i++) {
      const [dx, dy] = [x - at.x, y - at.y]
      const left = Math.hypot(dx, dy)
      if (left < 0.02) break
      const way = Math.min(0.05, left)
      at = world.move(at, [(dx / left) * way, (dy / left) * way])
    }
    expect(Math.hypot(x - at.x, y - at.y), `way to ${local}`).toBeLessThan(0.05)
    return at.feet - house.lage.ok_eg_nn
  }

  expect(walkTo([3.9, 7.65])).toBeCloseTo(0) // hall, through the front door
  expect(walkTo([2, 7.65])).toBeCloseTo(0) // bathroom
  expect(walkTo([3.95, 7.9])).toBeCloseTo(0)
  const climb: Vec2[] = [[7.1, 7.9], [7.1, 6.85], [4, 6.85]]
  expect(climb.map(walkTo)).toEqual([expect.closeTo(1.45), expect.closeTo(1.45), expect.closeTo(2.9)])
  expect(walkTo([2.45, 5.8])).toBeCloseTo(2.9)
  expect(walkTo([2.45, 1.1])).toBeCloseTo(2.9) // west room, under the dormer
  expect(walkTo([2.45, 5.8])).toBeCloseTo(2.9)
  expect(walkTo([4, 6.85])).toBeCloseTo(2.9)
  const down: Vec2[] = [[7.1, 6.85], [7.1, 7.9], [3.95, 7.9]]
  expect(down.map(walkTo)).toEqual([expect.closeTo(1.45), expect.closeTo(1.45), expect.closeTo(0)])
  expect(walkTo([3.92, 5.9])).toBeCloseTo(0)
  expect(walkTo([3.92, 3])).toBeCloseTo(0) // living room
  expect(walkTo([7.2, 1.5])).toBeCloseTo(0)
  expect(walkTo([7.2, -2])).toBeCloseTo(-0.02) // terrace
  expect(walkTo([7, -7.5])).toBeLessThan(-1.5) // garden
  expect(walkTo([14.2, -1])).toBeLessThan(-0.6)
  expect(walkTo([14.2, 4])).toBeCloseTo(-0.6) // garage, through the back door
  expect(walkTo([14.2, 9.5])).toBeCloseTo(-0.3) // carport
  expect(walkTo([14.2, 13.5])).toBeGreaterThan(-0.4) // out at the other end
})
