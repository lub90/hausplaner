import { describe, expect, it } from 'vitest'
import { houseToWorld, worldToHouse } from './house.ts'
import { contains, distance, type Vec2 } from './plane.ts'
import { testHouse, testPlot } from './testhouse.ts'
import { parseHouse, parsePlot } from './validate.ts'
import { spotOf } from './pins.ts'
import { hasPlace, placeHere, visit } from './visit.ts'
import { createWorld, startPose } from './walk.ts'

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

  it('looks at furniture from the front', () => {
    const sofa = { id: 'sofa', name: 'Sofa', art: 'sofa', ort: [6, 4], breite: 2, tiefe: 0.9, hoehe: 0.8, drehung: 90 }
    const furnished = build((h) => (h.geschosse[0].moebel = [sofa]))
    const pose = visit(furnished, { bauteil: 'sofa' })!
    // Turned by 90°, the back faces -x.
    expect(worldToHouse(lage, [pose.x, pose.y])).toEqual([expect.closeTo(7.5, 1), expect.closeTo(4, 6)])
    expect(offBy(pose, houseToWorld(lage, [6, 4]))).toBeLessThan(0.01)
    expect(hasPlace(furnished.house!, { bauteil: 'sofa' })).toBe(true)
  })

  it('looks at windows and walls from inside', () => {
    for (const bauteil of ['fenster', 'eg-o', 'giebel']) {
      const pose = visit(world, { bauteil })!
      const [x, y] = worldToHouse(lage, [pose.x, pose.y])
      expect(x > 0.3 && x < 9.7 && y > 0.3 && y < 7.7).toBe(true)
    }
  })

  it('looks at walls and openings nearly straight on, however the house is turned', () => {
    for (const drehung of [0, 30, 90, 200, 311]) {
      const turned = build((h) => (h.lage.drehung = drehung))
      for (const [bauteil, straight] of [['fenster', 270], ['eg-o', 0], ['eg-n', 90], ['giebel', 180]] as const) {
        const pose = visit(turned, { bauteil })!
        const angle = ((((pose.heading - drehung - straight) % 360) + 540) % 360) - 180
        expect(Math.abs(angle), `${bauteil} at ${drehung}`).toBeLessThan(45)
      }
    }
  })

  /** Two rooms with a wall between them, and a small one. */
  const split = (drehung = 30, more: (house: any) => void = () => {}) => build((h) => {
    h.lage.drehung = drehung
    h.geschosse[0].treppen = []
    h.geschosse[1].oeffnungen = []
    h.geschosse[0].waende.push({ id: 'mitte', von: [5, 0.3], bis: [5, 7.7], staerke: 0.2 })
    h.geschosse[0].oeffnungen = [{ id: 'west', wand: 'eg-s', art: 'fenster', abstand: 4, breite: 0.6, hoehe: 1, bruestung: 1 }]
    h.geschosse[0].raeume = [
      { id: 'links', name: 'L', umriss: [[0.3, 0.3], [4.9, 0.3], [4.9, 7.7], [0.3, 7.7]] },
      { id: 'rechts', name: 'R', umriss: [[5.1, 0.3], [9.7, 0.3], [9.7, 7.7], [5.1, 7.7]] },
    ]
    more(h)
  })
  const local = (w: ReturnType<typeof build>, location: Parameters<typeof visit>[1]): Vec2 => {
    const pose = visit(w, location)!
    return worldToHouse(w.house!.lage, [pose.x, pose.y])
  }
  it('never stands behind a wall that hides the place', () => {
    for (const drehung of [0, 30, 90, 180, 200, 270]) {
      const w = split(drehung)
      const x = (location: Parameters<typeof visit>[1]) => {
        const pose = visit(w, location)!
        return worldToHouse(w.house!.lage, [pose.x, pose.y])[0]
      }
      expect(x({ bauteil: 'west' })).toBeLessThan(5)
      for (const y of [0.35, 2, 7.65]) {
        expect(x({ geschoss: 'eg', punkt: [4.85, y] })).toBeLessThan(4.9)
        expect(x({ geschoss: 'eg', punkt: [5.15, y] })).toBeGreaterThan(5.1)
      }
    }
  })
  it('looks for walls in between also where no rooms are drawn', () => {
    const w = split(30, (h) => (h.geschosse[0].raeume = []))
    for (const y of [0.35, 2, 7.65]) {
      expect(local(w, { geschoss: 'eg', punkt: [4.85, y] })[0]).toBeLessThan(4.9)
      expect(local(w, { geschoss: 'eg', punkt: [5.15, y] })[0]).toBeGreaterThan(5.1)
    }
  })
  it('minds only the walls of the same floor', () => {
    // Seen from [6.35, 2] upstairs, the wall on the ground floor is in between.
    const point: Vec2 = [4.85, 2]
    const w = split(30, (h) => h.geschosse[1].waende.push({ id: 'oben', von: [4.85, 1], bis: [4.85, 3], staerke: 0.1 }))
    expect(local(w, { geschoss: 'dg', punkt: point })[0]).toBeCloseTo(6.35)
  })
  it('sees through a door, but stays in the room of the place', () => {
    const door = (h: any) => h.geschosse[0].oeffnungen.push({ id: 'offen', wand: 'mitte', art: 'durchgang', abstand: 1, breite: 2, hoehe: 2 })
    // A closet-like corner: the only free spots look through the passage.
    const w = split(30, (h) => {
      door(h)
      h.geschosse[0].raeume = [{ id: 'nische', name: 'N', umriss: [[5.1, 2.2], [5.25, 2.2], [5.25, 2.4], [5.1, 2.4]] }]
      h.geschosse[0].waende.push({ id: 'hinten', von: [5.3, 0.3], bis: [5.3, 7.7], staerke: 0.1 })
    })
    expect(local(w, { bauteil: 'nische' })[0]).toBeLessThan(5)
    // Without a room the first direction leads through the passage.
    const at: Parameters<typeof visit>[1] = { geschoss: 'eg', punkt: [4.88, 1.32] }
    expect(local(split(30, (h) => (door(h), (h.geschosse[0].raeume = []))), at)[0]).toBeGreaterThan(5)
    expect(local(split(30, door), at)[0]).toBeLessThan(4.9)
  })
  it('leaves a room without a free spot rather than giving up', () => {
    const w = split(30, (h) => (h.geschosse[0].raeume = [{ id: 'schlitz', name: 'S', umriss: [[0.3, 2], [0.45, 2], [0.45, 3], [0.3, 3]] }]))
    const [x] = local(w, { geschoss: 'eg', punkt: [0.4, 2.5] })
    expect(x > 0.45 && x < 4.9).toBe(true)
  })
  it('stays inside the house for a point close to the outer wall', () => {
    const pose = visit(world, { geschoss: 'eg', punkt: [5, 0.32] })!
    expect(worldToHouse(lage, [pose.x, pose.y])[1]).toBeGreaterThan(0.3)
  })
  it('stays on the floor beside a stairwell', () => {
    const pose = visit(world, { geschoss: 'dg', punkt: [4, 6] })!
    expect(pose.feet).toBeGreaterThan(103 - 0.35)
  })
  it('finds outside stairs', () => {
    const w = build((h) => (h.aussen.treppen = [{ id: 'garten', von: [2, -6], bis: [2, -4], breite: 1, steigungen: 2, hoehe_von: -0.3, hoehe_bis: -0.2 }]))
    const pose = visit(w, { bauteil: 'garten' })!
    expect(distance([pose.x, pose.y], houseToWorld(lage, [2, -5]))).toBeLessThan(2.6)
  })
  it('stands inside an angled room', () => {
    const corner: Vec2[] = [[0.3, 0.3], [8, 0.3], [8, 1.5], [1.5, 1.5], [1.5, 5], [0.3, 5]]
    const w = build((h) => (h.geschosse[1].raeume = [{ id: 'winkel', name: 'W', umriss: corner }]))
    const pose = visit(w, { bauteil: 'winkel' })!
    expect(contains(corner, worldToHouse(lage, [pose.x, pose.y]))).toBe(true)
    // On the place itself, not beside a middle that lies outside the room.
    expect(pose.heading).toBe(0)
  })
  it('looks into a room without a free spot from beside it', () => {
    const w = build((h) => (h.geschosse[1].raeume = [{ id: 'schacht', name: 'S', umriss: [[0.3, 3], [0.45, 3], [0.45, 5], [0.3, 5]] }]))
    const pose = visit(w, { bauteil: 'schacht' })!
    expect(pose.feet).toBeCloseTo(103)
    expect(w.blocked(pose)).toBe(false)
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

it('finds parts of dormers and outbuildings', () => {
  const world = build((h) => {
    h.dach.gauben = [{ id: 'gaube', seite: 'klein', abstand: 3, breite: 4, zurueck: 0.5, hoehe: 2.3, wandstaerke: 0.2 }]
    h.dach.aufbauten = [{ id: 'kamin', art: 'schornstein', seite: 'gross', abstand: 5, breite: 0.5, zurueck: 2, laenge: 0.5 }]
    h.geschosse[1].oeffnungen.push({ id: 'blick', wand: 'gaube', art: 'fenster', abstand: 1, breite: 2, hoehe: 0.5, bruestung: 1.7 })
    h.aussen.nebengebaeude = [{
      id: 'garage', name: 'Garage', umriss: [[12, 0], [16, 0], [16, 6], [12, 6]], hoehe_ok: -0.2, hoehe: 2.5,
      waende: [{ id: 'garage-w', von: [12.1, 0], bis: [12.1, 6], staerke: 0.2 }], stuetzen: [{ id: 'pfosten', ort: [15.9, 0.1] }],
    }]
  })
  const near = (bauteil: string, local: Vec2, floor: number) => {
    const pose = visit(world, { bauteil })!
    expect(pose.feet, bauteil).toBeCloseTo(floor, 1)
    expect(distance(worldToHouse(world.house!.lage, [pose.x, pose.y]), local), bauteil).toBeLessThan(3)
  }
  near('blick', [5, 0.6], 103)
  near('garage', [14, 3], 99.8)
  near('garage-w', [12.1, 3], 99.8)
  near('pfosten', [15.9, 0.1], 99.8)
  for (const bauteil of ['gaube', 'kamin']) {
    expect(hasPlace(world.house!, { bauteil })).toBe(true)
    expect(visit(world, { bauteil })).not.toBeNull()
  }
  expect(hasPlace(world.house!, { bauteil: 'gibtsnicht' })).toBe(false)
})

describe('exact spots', () => {
  const turned = (change: (h: any) => void = () => {}) => {
    const raw = testHouse()
    raw.lage = { bezugspunkt: [3, -2], drehung: 30, ok_eg_nn: 100 }
    raw.geschosse[0]!.waende!.push({ id: 'innen', von: [6.5, 0.3], bis: [6.5, 5], staerke: 0.2 })
    change(raw)
    const [plot, house] = [parsePlot(JSON.stringify(testPlot())), parseHouse(JSON.stringify(raw))]
    if (!plot.ok || !house.ok) throw new Error('test data')
    return createWorld(plot.value, house.value)
  }
  it.each([[0.1, 6.4], [-0.1, 6.6]])('stands on the side of the wall where the note hangs (%d)', (y, face) => {
    const w = turned()
    const place = { bauteil: 'innen', stelle: [2, y, 2.3] as [number, number, number] }
    const pose = visit(w, place)!
    const [x] = worldToHouse(w.house!.lage, [pose.x, pose.y])
    expect(Math.sign(x - 6.5)).toBe(Math.sign(face - 6.5))
    const [sx, sy, sz] = spotOf(w, place)!
    // Heading and pitch lead from the eyes to the note.
    const away = Math.hypot(sx - pose.x, sy - pose.y)
    expect(pose.pitch).toBeCloseTo((Math.atan2(sz - pose.feet - 1.58, away) * 180) / Math.PI, 1)
    expect(Math.cos(((pose.heading - (Math.atan2(sy - pose.y, sx - pose.x) * 180) / Math.PI) * Math.PI) / 180)).toBeGreaterThan(0.99)
  })
  it('stands below a note on the ceiling and in front of one outside', () => {
    const w = turned()
    expect(visit(w, { bauteil: 'dg', stelle: [5, 3, -0.4] })!.feet).toBeCloseTo(100, 2)
    const outside = visit(w, { bauteil: 'eg-s', stelle: [2, -0.15, 1.5] })!
    expect(outside.feet).toBeCloseTo(99.7, 2)
    expect(worldToHouse(w.house!.lage, [outside.x, outside.y])[1]).toBeLessThan(0)
  })
  it('goes to a note in the air, in the house and on the plot', () => {
    const w = turned()
    expect(visit(w, { geschoss: 'dg', punkt: [5, 3], hoehe: 1.5 })!.feet).toBeCloseTo(103, 2)
    const pose = visit(w, { punkt: [-15, -15], hoehe: 5 })!
    expect(pose.feet).toBeCloseTo(99.7, 2)
    expect(pose.pitch).toBeGreaterThan(50)
  })
  it('stands in the room of the note, not next door', () => {
    const w = turned((h) => (h.geschosse[0].raeume = [
      { id: 'kammer', name: 'Kammer', umriss: [[0.3, 0.3], [1.5, 0.3], [1.5, 7.7], [0.3, 7.7]] },
      { id: 'saal', name: 'Saal', umriss: [[1.5, 0.3], [6.4, 0.3], [6.4, 7.7], [1.5, 7.7]] },
    ]))
    const pose = visit(w, { geschoss: 'eg', punkt: [1.4, 2], hoehe: 1.5 })!
    expect(worldToHouse(w.house!.lage, [pose.x, pose.y])[0]).toBeLessThan(1.5)
  })
  it('stands on the terrace for a note above it', () => {
    const w = turned((h) => (h.aussen = { terrassen: [{ id: 'terrasse', name: 'Terrasse', umriss: [[0, -4], [4, -4], [4, 0], [0, 0]], hoehe_ok: 0.8 }] }))
    expect(visit(w, { bauteil: 'terrasse', stelle: [2, 2, 1.5] })!.feet).toBeCloseTo(100.8, 2)
  })
  it('never looks up or down steeper than the mouse can', () => {
    expect(visit(turned(), { punkt: [-15, -15], hoehe: -60 })!.pitch).toBe(-85)
    expect(visit(turned(), { punkt: [-15, -15], hoehe: 60 })!.pitch).toBe(85)
  })
  it('sees dormers and parts on the roof from the entrance', () => {
    const w = turned((h) => {
      h.dach.gauben = [{ id: 'gaube', seite: 'klein', abstand: 3, breite: 2, zurueck: 0.5, hoehe: 2.3 }]
      h.dach.aufbauten = [{ id: 'solar', art: 'solar', seite: 'gross', abstand: 2, breite: 3, zurueck: 1, laenge: 2 }]
    })
    for (const bauteil of ['gaube', 'solar']) expect(visit(w, { bauteil, stelle: [0.5, 0, 0.5] }), bauteil).toMatchObject(startPose(w))
  })
  it('shows a note on top of the roof from the entrance, and none on a missing part', () => {
    const w = turned()
    expect(visit(w, { bauteil: 'dach', stelle: [5, 4, 9] })).toMatchObject(startPose(w))
    expect(visit(w, { bauteil: 'fehlt', stelle: [1, 1, 1] })).toBeNull()
  })
})
