import { describe, expect, it } from 'vitest'
import { houseToWorld, worldToHouse } from './house.ts'
import { distance, type Vec2 } from './plane.ts'
import { testHouse, testPlot } from './testhouse.ts'
import { parseHouse, parsePlot } from './validate.ts'
import { placeHere, visit } from './visit.ts'
import { createWorld } from './walk.ts'

function build(change: (house: any) => void = () => {}) {
  const raw: any = testHouse()
  raw.geschosse[1].raeume = [{ id: 'bad', name: 'Bad', umriss: [[0.3, 0.3], [4, 0.3], [4, 5], [0.3, 5]] }]
  raw.geschosse[1].oeffnungen = [{ id: 'giebel', wand: 'dg-w', art: 'fenster', abstand: 3, breite: 1, hoehe: 1, bruestung: 1 }]
  raw.aussen = { terrassen: [{ id: 'terrasse', name: 'T', umriss: [[0, -4], [4, -4], [4, 0], [0, 0]], hoehe_ok: -0.2 }], treppen: [] }
  raw.lage = { bezugspunkt: [2, 3], drehung: 30, ok_eg_nn: 100 }
  change(raw)
  const [house, plot] = [parseHouse(JSON.stringify(raw)), parsePlot(JSON.stringify(testPlot()))]
  if (!house.ok || !plot.ok) throw new Error('invalid test data')
  return createWorld(plot.value, house.value)
}

describe('visiting a place', () => {
  const world = build()
  const { lage } = world.house!
  /** Angle between the viewing direction and the way to the target. */
  const offBy = (pose: { x: number; y: number; heading: number }, target: Vec2) => {
    const way = (Math.atan2(target[1] - pose.y, target[0] - pose.x) * 180) / Math.PI
    return Math.abs(((pose.heading - way + 540) % 360) - 180)
  }

  it.each<[string, Vec2, number]>([
    ['fenster', [7.9, 0.15], 100], ['giebel', [0.15, 4.35], 103], ['eg-o', [9.85, 4], 100], ['treppe', [4, 6], 100], ['bad', [2.15, 2.65], 103],
    ['terrasse', [2, -2], 99.8],
  ])('stands near %s on the right floor and looks at it', (bauteil, local, floor) => {
    const pose = visit(world, { bauteil })!
    const target = houseToWorld(lage, local)
    expect(world.blocked(pose)).toBe(false)
    expect(pose.feet).toBeCloseTo(floor, 1)
    expect(distance([pose.x, pose.y], target)).toBeLessThan(3)
    if (distance([pose.x, pose.y], target) > 0.01) expect(offBy(pose, target)).toBeLessThan(0.01)
  })

  it('looks at windows and walls from inside', () => {
    for (const bauteil of ['fenster', 'eg-o', 'giebel']) {
      const pose = visit(world, { bauteil })!
      const [x, y] = worldToHouse(lage, [pose.x, pose.y])
      expect(x > 0.3 && x < 9.7 && y > 0.3 && y < 7.7).toBe(true)
    }
  })

  it('finds a point in a storey and one on the plot', () => {
    const pose = visit(world, { geschoss: 'dg', punkt: [5, 3] })!
    expect(pose.feet).toBeCloseTo(103)
    expect(distance([pose.x, pose.y], houseToWorld(lage, [5, 3]))).toBeLessThan(0.01)
    expect(visit(world, { punkt: [-15, -15] })).toMatchObject({ x: -15, y: -15, feet: 99.7 })
  })

  it('looks at the house from outside for the roof and whole storeys', () => {
    for (const bauteil of ['dach', 'eg']) expect(visit(world, { bauteil })!.feet).toBeCloseTo(99.7, 1)
  })

  it('knows when the place does not exist here', () => {
    expect(visit(world, { bauteil: 'fehlt' })).toBeNull()
    expect(visit(world, { geschoss: 'ug', punkt: [1, 1] })).toBeNull()
    const noHouse = createWorld(world.plot, null)
    expect(visit(noHouse, { bauteil: 'eg' })).toBeNull()
    expect(visit(noHouse, { punkt: [0, 0] })).not.toBeNull()
  })

  it('gives up when everything around is blocked', () => {
    // In the middle of the neighbour's building, far from any free ground.
    const plot = structuredClone(world.plot)
    plot.nachbargebaeude[0]!.grundriss = [[-19, -19], [29, -19], [29, 29], [-19, 29]]
    expect(visit(createWorld(plot, null), { punkt: [5, 5] })).toBeNull()
  })

  it('names the place where someone stands, and finds it again', () => {
    const inside = visit(world, { geschoss: 'dg', punkt: [5, 3] })!
    expect(placeHere(world, inside)).toEqual({ geschoss: 'dg', punkt: [5, 3] })
    expect(placeHere(world, { x: -15.123, y: -15, feet: 99.7 })).toEqual({ punkt: [-15.12, -15] })
  })
})
