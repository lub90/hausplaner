import { join } from 'node:path'
import { expect, it } from 'vitest'
import { floorHints, floorLevels } from '../kern/floors.ts'
import { hints } from '../kern/hints.ts'
import { houseToWorld } from '../kern/house.ts'
import type { Vec2 } from '../kern/plane.ts'
import { visit } from '../kern/visit.ts'
import { checkRules } from '../kern/rules.ts'
import { createWorld, startPose } from '../kern/walk.ts'
import { ProjectStore } from './load.ts'

it('lets a visitor walk through the example house', async () => {
  const store = new ProjectStore(join(import.meta.dirname, '..', 'beispiele', 'musterhaus'))
  await store.reload()
  const { plot, surroundings, variants, points, problems, warnings, hints: links } = store.state
  expect({ problems, warnings }).toEqual({ problems: [], warnings: [] })
  expect(links).toEqual([])
  expect(surroundings).not.toBeNull()

  const house = variants[0]!.house!
  const world = createWorld(plot!, house)
  expect(hints(world)).toEqual([])
  expect(floorHints(house)).toEqual([])
  expect(floorLevels(house)[0]!.rooms[0]).toMatchObject({ id: 'wohnen', finished: 0, shell: expect.closeTo(-0.2, 9) })
  const results = Object.fromEntries(checkRules(world, store.state.rules, points).map((r) => [r.id, r.outcome]))
  // One of each result, so that the example shows what they look like.
  expect(results).toMatchObject({ grz: 'eingehalten', traufhoehe: 'unklar', vollgeschosse: 'unklar', baum: 'hinweis' })
  expect(new Set(Object.values(results))).toEqual(new Set(['eingehalten', 'verletzt', 'warnung', 'unklar', 'hinweis']))
  expect(points).toHaveLength(3)
  expect(store.state.talks).toHaveLength(1)
  for (const { id, ort } of points) expect(ort && visit(world, ort), `place of point ${id}`).not.toBeNull()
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
  expect(walkTo([2.45, 3.5])).toBeCloseTo(2.9)
  expect(walkTo([1.95, 3.5])).toBeCloseTo(2.9)
  expect(walkTo([1.95, 1.1])).toBeCloseTo(2.9) // west room beside the bed, under the dormer
  expect(walkTo([1.95, 3.5])).toBeCloseTo(2.9)
  expect(walkTo([2.45, 3.5])).toBeCloseTo(2.9)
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
