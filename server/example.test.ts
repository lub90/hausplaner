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

  expect(walkTo([4.45, 7.65])).toBeCloseTo(0) // hall, through the front door
  expect(walkTo([2, 7.65])).toBeCloseTo(0) // bathroom
  expect(walkTo([3.9, 7.65])).toBeCloseTo(0)
  expect(walkTo([3.9, 5.65])).toBeCloseTo(0)
  expect(walkTo([9.2, 5.65])).toBeCloseTo(2.9) // up the stairs
  expect(walkTo([9.85, 3])).toBeCloseTo(2.9) // east room
  expect(walkTo([9.85, 5.65])).toBeCloseTo(2.9)
  expect(walkTo([3.9, 5.65])).toBeCloseTo(0) // down again
  expect(walkTo([3.92, 3])).toBeCloseTo(0) // living room
  expect(walkTo([7.2, 1.5])).toBeCloseTo(0)
  expect(walkTo([7.2, -2])).toBeCloseTo(-0.02) // terrace
  expect(walkTo([7, -7.5])).toBeLessThan(-1.5) // garden
})
