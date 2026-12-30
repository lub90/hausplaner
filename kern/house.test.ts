import { describe, expect, it } from 'vitest'
import { houseToWorld, slabs, stairRuns, wallFace, wallShapes, worldToHouse } from './house.ts'
import { signedArea } from './plane.ts'
import { roofFaces, roofSkin, roofUnderside } from './roof.ts'
import { testHouse } from './testhouse.ts'
import { parseHouse } from './validate.ts'
import type { House } from './schema.ts'

function house(change?: (h: any) => void): House {
  const raw = testHouse()
  change?.(raw)
  const result = parseHouse(JSON.stringify(raw))
  if (!result.ok) throw new Error(result.errors.join('\n'))
  return result.value
}

describe('position of the house', () => {
  it('turns counterclockwise around the reference point', () => {
    const [x, y] = houseToWorld({ bezugspunkt: [5, 7], drehung: 90, ok_eg_nn: 0 }, [2, 0])
    expect(x).toBeCloseTo(5)
    expect(y).toBeCloseTo(9)
  })
  it('converts back', () => {
    const lage: House['lage'] = { bezugspunkt: [5, 7], drehung: 33, ok_eg_nn: 0 }
    const [x, y] = worldToHouse(lage, houseToWorld(lage, [3, -4]))
    expect(x).toBeCloseTo(3)
    expect(y).toBeCloseTo(-4)
  })
})

describe('roof', () => {
  it('starts at the knee wall and rises to the ridge', () => {
    const h = house()
    const under = roofUnderside(h)!
    expect(under([5, 0])).toBeCloseTo(4)
    expect(under([5, 8])).toBeCloseTo(4)
    expect(roofSkin(h)!.ridge).toBeCloseTo(0.3 / Math.cos(Math.PI / 6) + 4 + 4 * Math.tan(Math.PI / 6))
  })
  it('follows the ridge direction', () => {
    const h = house((r) => (r.dach.firstrichtung = 'y'))
    expect(roofUnderside(h)!([0, 4])).toBeCloseTo(4)
    expect(roofSkin(h)!.ridge).toBeCloseTo(0.3 / Math.cos(Math.PI / 6) + 4 + 5 * Math.tan(Math.PI / 6))
  })
  it('slopes on all four sides as a hip roof', () => {
    const h = house((r) => (r.dach.form = 'walmdach'))
    const under = roofUnderside(h)!
    expect(under([0, 4])).toBeCloseTo(4)
    expect(under([5, 0])).toBeCloseTo(4)
    expect(roofFaces(h)).toHaveLength(4)
  })
  it('stays level as a flat roof', () => {
    const h = house((r) => (r.dach.form = 'flachdach'))
    expect(roofUnderside(h)!([5, 4])).toBeCloseTo(4)
  })
  it.each([['satteldach', 'x'], ['satteldach', 'y'], ['walmdach', 'x'], ['flachdach', 'x']])(
    'draws %s with ridge %s: faces lie on the underside, look up and cover the overhang',
    (form, firstrichtung) => {
      const h = house((r) => Object.assign(r.dach, { form, firstrichtung }))
      const under = roofUnderside(h)!
      let area = 0
      for (const face of roofFaces(h)) {
        let sum = 0
        face.forEach((a, i) => {
          const b = face[(i + 1) % face.length]!
          sum += (a[0] * b[1] - b[0] * a[1]) / 2
          expect(a[2]).toBeCloseTo(under([a[0], a[1]]))
        })
        expect(sum).toBeGreaterThan(0)
        area += sum
      }
      expect(area).toBeCloseTo(11 * 9)
    },
  )
})

describe('walls', () => {
  it('end below the next slab', () => {
    const wall = wallShapes(house()).find((w) => w.wall.id === 'eg-s')!
    expect(wall.top.map((p) => p[1])).toEqual([expect.closeTo(2.7), expect.closeTo(2.7)])
  })
  it('rise to the ridge at the gable', () => {
    const gable = wallShapes(house()).find((w) => w.wall.id === 'dg-o')!
    expect(gable.top).toHaveLength(3)
    expect(gable.top[0]![1]).toBeCloseTo(1)
    expect(gable.top[1]![1]).toBeCloseTo(1 + 4 * Math.tan(Math.PI / 6))
    expect(gable.top[2]![1]).toBeCloseTo(1)
  })
  it('fill the corners', () => {
    const wall = wallShapes(house()).find((w) => w.wall.id === 'eg-s')!
    expect([wall.before, wall.after]).toEqual([0.15, 0.15])
  })
  it('carry their openings', () => {
    const wall = wallShapes(house()).find((w) => w.wall.id === 'eg-s')!
    expect(wall.openings.map((o) => o.id)).toEqual(['tuer', 'fenster'])
  })
})

it('leaves exactly the openings free in the wall face', () => {
  const h = house((r) => (r.geschosse[0].oeffnungen[1].bruestung = 0.4))
  const { outline, holes } = wallFace(wallShapes(h).find((w) => w.wall.id === 'eg-s')!)
  expect(holes).toHaveLength(1)
  // 10 m with corners × 2.7 m, less the door 1 × 2.1 m; the window 1.5 × 2.2 m is a hole.
  expect(Math.abs(signedArea(outline))).toBeCloseTo(27 - 2.1, 1)
  expect(Math.abs(signedArea(holes[0]!))).toBeCloseTo(3.3, 1)
})

it('cuts the stairwell into the slab above only', () => {
  const [ground, attic] = slabs(house())
  expect(ground!.holes).toHaveLength(0)
  expect(attic!.holes).toEqual([[[2, 5.5], [6, 5.5], [6, 6.5], [2, 6.5]]])
})

it('cuts the stairwell into every slab the stair passes', () => {
  const holes = slabs(house((h) => {
    h.geschosse.splice(1, 0, { ...h.geschosse[1], id: 'og', waende: [], hoehe_ok: 2.8 })
    h.geschosse[2].hoehe_ok = 5.6
  })).map((s) => s.holes.length)
  expect(holes).toEqual([0, 1, 1])
})

it('gives stairs their height from the storeys', () => {
  expect(stairRuns(house())[0]).toMatchObject({ bottom: 0, top: 3, steps: 16 })
})
