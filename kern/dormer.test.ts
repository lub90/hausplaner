import { describe, expect, it } from 'vitest'
import { wallFace, wallHeight, wallShapes } from './house.ts'
import { floorHeightLines, heightLines } from './heights.ts'
import { signedArea, type Vec2 } from './plane.ts'
import { dormers, ridgeHeight, roofUnderside } from './roof.ts'
import type { House } from './schema.ts'
import { testHouse } from './testhouse.ts'
import { parseHouse } from './validate.ts'

// 10 × 8 m, ridge along x at y = 4, 45 degrees, no knee wall: the underside is as high as the distance to the eaves.
const dormer = { id: 'gaube', seite: 'klein', abstand: 3, breite: 4, zurueck: 1, hoehe: 2.5, wandstaerke: 0.2 }
function parse(change: (h: any) => void = () => {}) {
  const raw = testHouse()
  Object.assign(raw.dach!, { neigung: 45, kniestock: 0, gauben: [{ ...dormer }] })
  change(raw)
  return parseHouse(JSON.stringify(raw))
}
function house(change?: (h: any) => void): House {
  const result = parse(change)
  if (!result.ok) throw new Error(result.errors.join('\n'))
  return result.value
}
const errors = (change: (h: any) => void) => {
  const result = parse(change)
  return result.ok ? '' : result.errors.join('\n')
}

describe('underside with a dormer', () => {
  it.each<[string, Vec2, number]>([
    ['in the dormer', [5, 1.5], 2.5],
    ['before its front', [5, 0.5], 0.5],
    ['beside it', [2.5, 1.5], 1.5],
    ['behind it, where the main roof is higher', [5, 3], 3],
    ['on the other side', [5, 6.5], 1.5],
  ])('%s', (_, p, height) => expect(roofUnderside(house())!(p)).toBeCloseTo(3 + height))

  it('sits on the far side with the large coordinate', () => {
    const under = roofUnderside(house((h) => (h.dach.gauben[0].seite = 'gross')))!
    expect(under([5, 6.5])).toBeCloseTo(5.5)
    expect(under([5, 1.5])).toBeCloseTo(4.5)
  })
  it('turns with the ridge', () => {
    const under = roofUnderside(house((h) => (h.dach.firstrichtung = 'y')))!
    expect(under([1.5, 5])).toBeCloseTo(5.5)
    expect(under([5, 1.5])).toBeCloseTo(3 + 5)
  })
  it('counts the knee wall', () => {
    const [d] = dormers(house((h) => (h.dach.kniestock = 0.5)))
    expect(d!.back).toBeCloseTo(2)
  })
  it('leaves the ridge where it is', () => expect(ridgeHeight(house())).toBeCloseTo(7))
})

describe('walls', () => {
  const shape = (h: House, id: string) => wallShapes(h).find((w) => w.wall.id === id)!
  const inner = (von: Vec2, bis: Vec2) => (h: any) => h.geschosse[1].waende.push({ id: 'innen', von, bis, staerke: 0.1 })
  const closeTo = (points: Vec2[]) => points.map((p) => p.map((v) => expect.closeTo(v)))

  it('jump up at the cheeks', () => {
    const w = shape(house(inner([2, 1.5], [8, 1.5])), 'innen')
    expect(w.top).toEqual(closeTo([[0, 1.5], [1, 1.5], [1, 2.5], [5, 2.5], [5, 1.5], [6, 1.5]]))
  })
  it('run level through the dormer and on to the ridge', () => {
    const w = shape(house(inner([5, 0.3], [5, 4])), 'innen')
    expect(w.top).toEqual(closeTo([[0, 0.3], [0.7, 1], [0.7, 2.5], [2.2, 2.5], [3.7, 4]]))
  })
  it('have a front between the cheeks that hangs on the roof', () => {
    const front = shape(house(), 'gaube')
    expect(front.wall).toMatchObject({ von: closeTo([[3, 1.1]])[0], bis: closeTo([[7, 1.1]])[0], staerke: 0.2 })
    expect(front.top).toEqual(closeTo([[0, 2.5], [4, 2.5]]))
    expect(front.bottom).toEqual(closeTo([[0, 1], [4, 1]]))
    expect(Math.abs(signedArea(wallFace(front).outline))).toBeCloseTo(6)
  })
  it('have a front down to the floor when wanted', () => {
    expect(shape(house((h) => (h.dach.gauben[0].bis_boden = true)), 'gaube').bottom).toBeUndefined()
  })
  it('have cheeks that fill the triangle above the roof', () => {
    const cheeks = wallShapes(house()).filter((w) => w.wall.id.startsWith('gaube-'))
    expect(cheeks.map((w) => w.wall.von[0])).toEqual([expect.closeTo(3.1), expect.closeTo(6.9)])
    // From the front's inner side (1.2 m) to where the roof reaches 2.5 m.
    for (const w of cheeks) expect(Math.abs(signedArea(wallFace(w).outline))).toBeCloseTo(1.3 ** 2 / 2)
  })
  it('need no front when the dormer rises from the outer wall', () => {
    const h = house((r) => (r.dach.gauben[0].zurueck = 0))
    expect(shape(h, 'gaube')).toBeUndefined()
    expect(wallHeight(h, h.geschosse[1]!, [5, 0.15])).toBeCloseTo(2.5)
    // Its cheeks begin inside the wall, or two faces would lie in one place.
    const cheeks = wallShapes(h).filter((w) => w.wall.id.startsWith('gaube-'))
    expect(cheeks.map((w) => w.wall.von)).toEqual([[expect.closeTo(3.1), expect.closeTo(0.02)], [expect.closeTo(6.9), expect.closeTo(0.02)]])
  })
  it('carry windows in the front', () => {
    const h = house((r) => (r.geschosse[1].oeffnungen = [{ id: 'f', wand: 'gaube', art: 'fenster', abstand: 1, breite: 2, hoehe: 1.2, bruestung: 1.1 }]))
    expect(shape(h, 'gaube').openings.map((o) => o.id)).toEqual(['f'])
    expect(wallFace(shape(h, 'gaube')).holes).toHaveLength(1)
  })
})

// An outline away from the origin: 10 m along x from 3, 8 m along y from 2. Every place is given as distance
// along the ridge from the small end and from the eaves of the dormer's side.
describe.each([['x', 'klein'], ['x', 'gross'], ['y', 'klein'], ['y', 'gross']])('ridge along %s, side %s', (firstrichtung, seite) => {
  const depth = firstrichtung === 'x' ? 8 : 10
  const at = (u: number, v: number): Vec2 => {
    const across = seite === 'klein' ? v : depth - v
    return firstrichtung === 'x' ? [3 + u, 2 + across] : [3 + across, 2 + u]
  }
  const moved = (h: any) => {
    const by = ([x, y]: Vec2): Vec2 => [x + 3, y + 2]
    for (const storey of h.geschosse) {
      storey.umriss = storey.umriss.map(by)
      for (const w of storey.waende) Object.assign(w, { von: by(w.von), bis: by(w.bis) })
    }
    h.geschosse[0].treppen = []
    h.dach.firstrichtung = firstrichtung
    h.dach.gauben[0].seite = seite
  }
  const near = (p: Vec2) => p.map((v) => expect.closeTo(v))

  it('raises the ceiling at the right place only', () => {
    const under = roofUnderside(house(moved))!
    expect(under(at(5, 1.5))).toBeCloseTo(5.5)
    for (const u of [2.9, 7.1]) expect(under(at(u, 1.5))).toBeCloseTo(4.5)
    expect(under(at(5, 0.9))).toBeCloseTo(3.9)
    expect(under(at(5, depth - 1.5))).toBeCloseTo(4.5)
  })
  it('places front and cheeks', () => {
    const shapes = wallShapes(house(moved))
    const [front, a, b] = ['gaube', 'gaube-a', 'gaube-b'].map((id) => shapes.find((w) => w.wall.id === id)!.wall)
    expect([front!.von, front!.bis]).toEqual([near(at(3, 1.1)), near(at(7, 1.1))])
    expect([a!.von, a!.bis]).toEqual([near(at(3.1, 1.2)), near(at(3.1, 2.5))])
    expect([b!.von, b!.bis]).toEqual([near(at(6.9, 1.2)), near(at(6.9, 2.5))])
  })
  it('leads the height line into it', () => {
    expect(heightLines(house(moved), 2)).toContainEqual([near(at(3.2, 1.2)), near(at(6.8, 1.2))])
  })
  it('ends at the gable', () => {
    const length = 18 - depth
    const width = (breite: number) => (h: any) => (moved(h), (h.dach.gauben[0].breite = breite))
    expect(errors(width(length - 3))).toBe('')
    expect(errors(width(length - 2.9))).toMatch(/über das Dach/)
  })
})

describe('mistakes', () => {
  const window = (part: object) => (h: any) =>
    (h.geschosse[1].oeffnungen = [{ id: 'f', wand: 'gaube', art: 'fenster', abstand: 1, breite: 2, hoehe: 1.2, bruestung: 1.1, ...part }])
  it.each<[string, (h: any) => void, RegExp]>([
    ['as high as the ridge', (h) => (h.dach.gauben[0].hoehe = 4), /„gaube“.*First/],
    ['below the roof', (h) => (h.dach.gauben[0].hoehe = 1), /„gaube“.*unter dem Dach/],
    ['past the gable', (h) => (h.dach.gauben[0].abstand = 6.5), /„gaube“.*über das Dach/],
    ['narrower than its walls', (h) => (h.dach.gauben[0].breite = 0.4), /„gaube“.*schmal/],
    ['with hardly any room between them', (h) => (h.dach.gauben[0].breite = 0.49), /„gaube“.*schmal/],
    ['shallower than its front', (h) => Object.assign(h.dach.gauben[0], { hoehe: 1.15 }), /„gaube“.*flach/],
    ['overlapping', (h) => h.dach.gauben.push({ ...dormer, id: 'g2', abstand: 6 }), /„gaube“ und „g2“ überschneiden/],
    ['on a hip roof', (h) => (h.dach.form = 'walmdach'), /Gauben.*Satteldach/],
    ['on a flat roof', (h) => (h.dach.form = 'flachdach'), /Gauben.*Satteldach/],
    ['with a taken id', (h) => (h.dach.gauben[0].id = 'eg-s'), /„eg-s“ kommt mehrfach/],
    ['window above the ceiling', window({ hoehe: 1.5 }), /„f“ ist höher/],
    ['window below a hanging front', window({ bruestung: 0.9 }), /„f“ beginnt unter/],
    ['door through a hanging front', window({ art: 'tuer', bruestung: 0, hoehe: 2 }), /„f“ beginnt unter/],
    ['window past the front', window({ abstand: 2.5 }), /ragt über das Ende/],
  ])('%s', (_, change, message) => expect(errors(change)).toMatch(message))

  it('allows dormers side by side and opposite each other', () => {
    expect(errors((h) => h.dach.gauben.push({ ...dormer, id: 'g2', abstand: 7, breite: 3 }, { ...dormer, id: 'g3', seite: 'gross' }))).toBe('')
  })
  it('checks an opening against the lower part beside the dormer', () => {
    const wall = (abstand: number) => (h: any) => {
      h.geschosse[1].waende.push({ id: 'innen', von: [2, 1.5], bis: [8, 1.5], staerke: 0.1 })
      h.geschosse[1].oeffnungen = [{ id: 't', wand: 'innen', art: 'tuer', abstand, breite: 1, hoehe: 2 }]
    }
    expect(errors(wall(2))).toBe('')
    expect(errors(wall(0.5))).toMatch(/„t“ ist höher/)
  })
  it('finds a low place in the middle of an opening', () => {
    const between = (h: any) => {
      h.dach.gauben = [{ ...dormer, abstand: 0, breite: 4 }, { ...dormer, id: 'g2', abstand: 5, breite: 4 }]
      h.geschosse[1].waende.push({ id: 'innen', von: [2, 1.5], bis: [8, 1.5], staerke: 0.1 })
      h.geschosse[1].oeffnungen = [{ id: 't', wand: 'innen', art: 'durchgang', abstand: 1, breite: 3, hoehe: 2 }]
    }
    expect(errors(between)).toMatch(/„t“ ist höher.*1,50 m/)
  })
})

describe('height lines', () => {
  const length = (lines: [Vec2, Vec2][]) => lines.reduce((sum, [a, b]) => sum + Math.hypot(b[0] - a[0], b[1] - a[1]), 0)
  const plain = (h: any) => ((h.dach.gauben = []), (h.geschosse[0].treppen = []))
  const without = (h: any) => (h.geschosse[0].treppen = [])

  it('run along both eaves', () => {
    expect(heightLines(house(plain), 1)).toEqual([
      closeLine([0, 1], [10, 1]),
      closeLine([0, 7], [10, 7]),
    ])
    expect(heightLines(house((h) => (plain(h), (h.dach.kniestock = 0.5))), 2)[0]).toEqual(closeLine([0, 1.5], [10, 1.5]))
  })
  const closeLine = (...ends: Vec2[]) => ends.map((p) => p.map((v) => expect.closeTo(v)))
  it('follow the ridge direction', () => {
    expect(heightLines(house((h) => (plain(h), (h.dach.firstrichtung = 'y'))), 1)[0]).toEqual(closeLine([1, 0], [1, 8]))
  })
  it('go around the room inside a dormer', () => {
    // Line at y = 2 with a detour of 0.8 m to the front's inner side at 1.2 m, twice.
    expect(length(heightLines(house(without), 2))).toBeCloseTo(10 + 10 + 2 * 0.8)
    expect(heightLines(house(without), 2)).toContainEqual(closeLine([3.2, 1.2], [6.8, 1.2]))
  })
  it('ignore a dormer that is too low or starts behind the line', () => {
    expect(length(heightLines(house((h) => (without(h), (h.dach.gauben[0].hoehe = 1.8))), 2))).toBeCloseTo(20)
    expect(length(heightLines(house(without), 1))).toBeCloseTo(20)
  })
  it('do not exist with a high knee wall, a low ridge, a flat roof or none', () => {
    expect(heightLines(house((h) => (h.dach.kniestock = 1)), 1)).toEqual([])
    expect(heightLines(house(plain), 4)).toEqual([])
    expect(heightLines(house((h) => (plain(h), (h.dach.form = 'flachdach'))), 1)).toEqual([])
    expect(heightLines(house((h) => (h.dach = null)), 1)).toEqual([])
  })
  it.each([[2.6, 0], [2.85, 0.25], [3.1, 0.5], [3, 0]])('reach into a dormer exactly as high as the line, floor at %d m', (hoehe_ok, kniestock) => {
    const equal = house((h) => (without(h), (h.geschosse[1].hoehe_ok = hoehe_ok), Object.assign(h.dach, { kniestock }), Object.assign(h.dach.gauben[0], { hoehe: 2, zurueck: 0.5 })))
    expect(heightLines(equal, 2)).toContainEqual(closeLine([3.2, 0.7], [6.8, 0.7]))
  })
  it('visit two dormers in order, however they are listed', () => {
    const two = house((h) => (without(h), (h.dach.gauben = [{ ...dormer, id: 'g2', abstand: 7, breite: 2 }, { ...dormer, abstand: 1 }])))
    expect(length(heightLines(two, 2))).toBeCloseTo(20 + 4 * 0.8)
  })
  it('form a rectangle under a hip roof', () => {
    const lines = heightLines(house((h) => (plain(h), (h.dach.form = 'walmdach'))), 1)
    expect(length(lines)).toBeCloseTo(2 * 8 + 2 * 6)
    expect(lines).toHaveLength(4)
  })
  it('stop at the stairwell where they lie on the floor', () => {
    // The stair of the test house lies at y 5.5 to 6.5, x 2 to 6; the 2 m line at y = 6.
    const lines = floorHeightLines(house((h) => (h.dach.gauben = [])), 2)
    expect(lines.slice(1)).toEqual([closeLine([0, 6], [2, 6]), closeLine([6, 6], [10, 6])])
  })
})
