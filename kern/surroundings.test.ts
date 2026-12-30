import { describe, expect, it } from 'vitest'
import type { Vec2 } from './plane.ts'
import { fenceParts, gable as anyGable, misplaced, runAlong, misfits } from './surroundings.ts'
import { testHouse, testPlot } from './testhouse.ts'
import { parseHouse, parseModel, parsePlot, parseSurroundings } from './validate.ts'

/** For outlines that surely have a roof. */
const gable = (...args: Parameters<typeof anyGable>) => anyGable(...args)!
const square: Vec2[] = [[0, 0], [4, 0], [4, 4]]
const full = () => ({
  format: 1,
  hinweis: 'intern',
  texturen: [{ id: 'wiese', bild: 'umgebung/wiese.jpg', breite: 3, hoehe: 2, hinweis: 'intern' }],
  boden: { textur: 'wiese', farbe: '#7d9a58' },
  flaechen: [{ id: 'weg', umriss: square, farbe: '#888888' }],
  zaeune: [{ id: 'zaun', verlauf: [[0, 0], [5, 0]], hoehe: 1, textur: 'wiese' }],
  gebaeude: [{ name: 'Nachbar', farbe: '#ffffff', seiten: [{ kante: 1, textur: 'wiese' }], dach: { form: 'satteldach', traufe: 2, first_kante: 2 } }],
  baeume: [{ id: 'baum', ort: [3, 3], hoehe: 6, breite: 4, art: 'laub' }],
  himmel: { oben: '#5588bb', unten: '#dddddd', bilder: [{ id: 'tal', bild: 'umgebung/tal.png', richtung: 315, breite: 80, horizont: 0.5 }] },
})
const parse = (change: (s: any) => void = () => {}) => {
  const raw = full()
  change(raw)
  return parseSurroundings(JSON.stringify(raw))
}

describe('format', () => {
  it('accepts everything at once and drops internal notes', () => {
    const result = parse()
    expect(result.ok).toBe(true)
    expect(JSON.stringify(result)).not.toContain('intern')
  })
  it('accepts an empty description', () =>
    expect(parseSurroundings('{"format":1}')).toMatchObject({ ok: true, value: { texturen: [], flaechen: [], baeume: [], himmel: null } }))
  it.each<[string, (s: any) => void, RegExp]>([
    ['unknown field', (s) => (s.boden.color = 1), /color/],
    ['duplicate id', (s) => (s.himmel.bilder[0].id = 'wiese'), /„wiese“ kommt mehrfach/],
    ['unknown texture on the ground', (s) => (s.boden.textur = 'x'), /Textur „x“/],
    ['unknown texture on an area', (s) => (s.flaechen[0].textur = 'x'), /Textur „x“/],
    ['unknown texture on a fence', (s) => (s.zaeune[0].textur = 'x'), /Textur „x“/],
    ['unknown texture on a building', (s) => (s.gebaeude[0].textur = 'x'), /Textur „x“/],
    ['unknown texture on a side', (s) => (s.gebaeude[0].seiten[0].textur = 'x'), /Textur „x“/],
    ['unknown texture on a roof', (s) => (s.gebaeude[0].dach.textur = 'x'), /Textur „x“/],
    ['duplicate id of area and fence', (s) => (s.flaechen[0].id = 'zaun'), /„zaun“ kommt mehrfach/],
    ['duplicate id of tree and fence', (s) => (s.baeume[0].id = 'zaun'), /„zaun“ kommt mehrfach/],
    ['area without extent', (s) => (s.flaechen[0].umriss = [[0, 0], [1, 0], [2, 0]]), /„weg“ hat keine Fläche/],
    ['fence without length', (s) => (s.zaeune[0].verlauf = [[1, 1], [1, 1]]), /„zaun“ hat keine Länge/],
    ['colour that is no colour', (s) => (s.boden.farbe = 'red;}'), /boden\.farbe/],
    ['sky colour that is no colour', (s) => (s.himmel.oben = 'blue'), /himmel\.oben/],
    ['texture without size', (s) => (s.texturen[0].breite = 0), /breite/],
  ])('refuses %s', (_, change, message) => {
    const result = parse(change)
    expect(result.ok ? '' : result.errors.join('\n')).toMatch(message)
  })
  const trees = (count: number) => Array.from({ length: count }, (_, i) => ({ id: `b${i}`, ort: [0, 0], hoehe: 1, breite: 1, art: 'busch' }))
  const long: Vec2[] = [[0, 0], [1000, 0], [0, 0], [1000, 0], [0, 0], [1000, 0]]
  it.each<[string, (s: any, value: any) => void, unknown, unknown]>([
    ['height of a tree', (s, v) => (s.baeume[0].hoehe = v), 60, 60.1],
    ['width of a tree', (s, v) => (s.baeume[0].breite = v), 40, 40.1],
    ['number of trees', (s, v) => (s.baeume = v), trees(300), trees(301)],
    ['height of a fence', (s, v) => (s.zaeune[0].hoehe = v), 20, 20.1],
    ['thickness of a fence', (s, v) => (s.zaeune[0].staerke = v), 5, 5.1],
    ['length of all fences', (s, v) => (s.zaeune[0].verlauf = v), long, [...long, [999, 0]]],
    ['width of a sky image', (s, v) => (s.himmel.bilder[0].breite = v), 360, 361],
    ['line of the horizon', (s, v) => (s.himmel.bilder[0].horizont = v), 1, 1.01],
    ['overhang', (s, v) => (s.gebaeude[0].dach.ueberstand = v), 3, 3.1],
    ['number of an edge', (s, v) => (s.gebaeude[0].seiten[0].kante = v), 1, 0],
  ])('limits the %s', (_, set, most, tooMuch) => {
    expect(parse((s) => set(s, most)).ok).toBe(true)
    expect(parse((s) => set(s, tooMuch)).ok).toBe(false)
  })
  it('limits the length of all fences together', () => {
    const fences = (each: number) => ['a', 'b'].map((id) => ({ id, verlauf: [[0, 0], [1000, 0], [0, 0], [each - 2000, 0]], hoehe: 1 }))
    expect(parse((s) => (s.zaeune = fences(2500))).ok).toBe(true)
    expect(parse((s) => (s.zaeune = fences(2700))).ok).toBe(false)
  })
  it('names neighbours and edges the plot does not have', () => {
    const plot = parsePlot(JSON.stringify(testPlot()))
    if (!plot.ok) throw new Error('plot')
    const check = (change?: (s: any) => void) => {
      const result = parse(change)
      return result.ok ? misfits(result.value, plot.value) : ['invalid']
    }
    expect(check()).toEqual([])
    expect(check((s) => (s.gebaeude[0].name = 'Fremd'))).toEqual([expect.stringMatching(/„Fremd“/)])
    expect(check((s) => (s.gebaeude[0].seiten[0].kante = 4))).toEqual([])
    expect(check((s) => (s.gebaeude[0].seiten[0].kante = 5))).toEqual([expect.stringMatching(/Kante 5/)])
    plot.value.nachbargebaeude[0]!.hoehe_m = 2
    expect(check()).toEqual([expect.stringMatching(/Traufe/)])
    plot.value.nachbargebaeude[0]!.hoehe_m = 2.1
    expect(check((s) => (s.gebaeude[0].dach.first_kante = 5))).toEqual([expect.stringMatching(/Kante 5/)])
    // The first corner twice: edge 1 has no length.
    plot.value.nachbargebaeude[0]!.grundriss.unshift([20, 0])
    expect(check((s) => (s.gebaeude[0].dach.first_kante = 1))).toEqual([expect.stringMatching(/Kante 1 .*keine Länge/)])
    expect(check()).toEqual([])
  })
})

describe('gable', () => {
  const top = (wall: { top: Vec2[] }) => Math.max(...wall.top.map((p) => p[1]))
  it('has two gable ends and two walls up to the eaves', () => {
    const { walls, roof } = gable([[0, 0], [10, 0], [10, 8], [0, 8]], 0, 3, 5, 0)
    expect(walls.map(top)).toEqual([3, 5, 3, 5])
    expect(walls[1]!.top).toEqual([[0, 3], [4, 5], [8, 3]])
    expect(roof).toHaveLength(2)
    const heights = roof.flat().map((p) => p[2])
    expect([Math.min(...heights), Math.max(...heights)]).toEqual([3, 5])
  })
  const close = (points: number[][]) => points.map((p) => p.map((n) => expect.closeTo(n)))
  it('puts both planes over the outline, with the overhang all around', () => {
    const { roof } = gable([[0, 0], [10, 0], [10, 8], [0, 8]], 0, 3, 5, 1)
    expect(roof).toEqual([
      close([[-1, -1, 2.5], [11, -1, 2.5], [11, 4, 5], [-1, 4, 5]]),
      close([[11, 9, 2.5], [-1, 9, 2.5], [-1, 4, 5], [11, 4, 5]]),
    ])
  })
  it('turns the roof with the outline', () => {
    const { walls, roof } = gable([[0, 0], [8, 6], [5, 10], [4.2, 9.4], [3.6, 10.2], [-3.6, 4.8]], 0, 3, 5, 0)
    expect(roof).toEqual([
      close([[0, 0, 3], [8, 6, 3], [6.2, 8.4, 5], [-1.8, 2.4, 5]]),
      close([[4.4, 10.8, 3], [-3.6, 4.8, 3], [-1.8, 2.4, 5], [6.2, 8.4, 5]]),
    ])
    // The ridge is not in the middle of this wall.
    expect(walls[1]!.top).toEqual(close([[0, 3], [3, 5], [5, 11 / 3]]))
  })
  it('gives no roof where none is possible', () => {
    const outline: Vec2[] = [[0, 0], [0, 0], [10, 0], [10, 8], [0, 8]]
    expect(anyGable(outline, 0, 3, 5, 0)).toBeNull()
    expect(anyGable(outline, 5, 3, 5, 0)).toBeNull()
    expect(anyGable(outline, 1, 5, 5, 0)).toBeNull()
    const whole = anyGable(outline, 1, 3, 5, 0)!
    expect([...whole.roof.flat(2), ...whole.walls.flatMap((w) => w.top.flat())].every(Number.isFinite)).toBe(true)
  })
  it('lowers the edge of the roof with the overhang', () => {
    const { roof } = gable([[0, 0], [10, 0], [10, 8], [0, 8]], 0, 3, 5, 1)
    const all = roof.flat()
    expect(Math.min(...all.map((p) => p[2]))).toBeCloseTo(2.5)
    expect(Math.min(...all.map((p) => p[1]))).toBeCloseTo(-1)
    expect(Math.min(...all.map((p) => p[0]))).toBeCloseTo(-1)
  })
  it('works for a turned outline with six corners, whichever way round', () => {
    const outline: Vec2[] = [[0, 0], [8, 6], [5, 10], [4.2, 9.4], [3.6, 10.2], [-3.6, 4.8]]
    for (const shape of [outline, [...outline].reverse()]) {
      const { walls } = gable(shape, shape === outline ? 0 : 4, 3, 5, 0)
      expect(walls).toHaveLength(6)
      for (const wall of walls) {
        expect(wall.top[0]![0]).toBe(0)
        expect(wall.top.at(-1)![0]).toBeCloseTo(wall.length)
        for (const [, z] of wall.top) expect(z).toBeLessThanOrEqual(5 + 1e-9)
      }
      expect(Math.max(...walls.map(top))).toBeCloseTo(5)
      // Neighbouring walls meet at the same height.
      walls.forEach((wall, i) => expect(wall.top.at(-1)![1]).toBeCloseTo(walls[(i + 1) % 6]!.top[0]![1]))
    }
  })
})

describe('line in steps', () => {
  it('keeps corners and length', () => {
    const run = runAlong([[0, 0], [1.2, 0], [1.2, 2]], 0.5)
    expect(run.map((p) => p.at)).toContainEqual([1.2, 0])
    expect(run.at(-1)!.at).toEqual([1.2, 2])
    expect(run.at(-1)!.s).toBeCloseTo(3.2)
    run.slice(1).forEach((p, i) => expect(p.s - run[i]!.s).toBeLessThanOrEqual(0.5 + 1e-9))
  })
  it('skips points that lie on each other', () =>
    expect(runAlong([[0, 0], [0, 0], [1, 0]], 1).map((p) => p.s)).toEqual([0, 1]))
})

describe('fence', () => {
  const slope = ([x]: Vec2) => 100 + x / 10
  const fence = { verlauf: [[0, 0], [1, 0], [1, 0], [1, 2]] as Vec2[], hoehe: 1.5, staerke: 0 }
  it('follows the ground and runs on around the corner', () => {
    const parts = fenceParts(fence, slope)
    for (const { corners: [a, b, c, d], uv } of parts) {
      expect([a![2], b![2]]).toEqual([slope([a![0], a![1]]), slope([b![0], b![1]])])
      expect([d![2] - a![2], c![2] - b![2]]).toEqual([expect.closeTo(1.5), expect.closeTo(1.5)])
      expect(uv).toEqual([[uv[0]![0], 0], [uv[1]![0], 0], [uv[1]![0], 1.5], [uv[0]![0], 1.5]])
    }
    parts.slice(1).forEach((part, i) => {
      expect(part.corners[0]).toEqual(parts[i]!.corners[1])
      expect(part.uv[0]![0]).toBeCloseTo(parts[i]!.uv[1]![0])
    })
    expect(parts[0]!.uv[0]![0]).toBe(0)
    expect(parts.at(-1)!.uv[1]![0]).toBeCloseTo(3)
  })
  it('has two sides, a top and two ends when it is thick', () => {
    const parts = fenceParts({ verlauf: [[0, 0], [0.4, 0]], hoehe: 1, staerke: 0.2 }, () => 100)
    const close = (points: number[][]) => points.map((p) => p.map((n) => expect.closeTo(n)))
    expect(parts.map((p) => p.corners)).toEqual([
      close([[0, 0.1, 100], [0.4, 0.1, 100], [0.4, 0.1, 101], [0, 0.1, 101]]),
      close([[0, -0.1, 100], [0.4, -0.1, 100], [0.4, -0.1, 101], [0, -0.1, 101]]),
      close([[0, -0.1, 101], [0.4, -0.1, 101], [0.4, 0.1, 101], [0, 0.1, 101]]),
      close([[0, -0.1, 100], [0, 0.1, 100], [0, 0.1, 101], [0, -0.1, 101]]),
      close([[0.4, -0.1, 100], [0.4, 0.1, 100], [0.4, 0.1, 101], [0.4, -0.1, 101]]),
    ])
    expect(parts[2]!.uv).toEqual([[0, 0], [0.4, 0], [0.4, 0.2], [0, 0.2]])
    expect(parts[3]!.uv).toEqual([[0, 0], [0.2, 0], [0.2, 1], [0, 1]])
  })
  it('keeps its thickness in a slanted direction', () => {
    const [left, right] = fenceParts({ verlauf: [[0, 0], [0.3, 0.4]], hoehe: 1, staerke: 0.2 }, () => 100)
    const foot = (part: typeof left) => part!.corners.slice(0, 2).map((p) => p.map((n) => expect.closeTo(n)))
    expect([[-0.08, 0.06, 100], [0.22, 0.46, 100]]).toEqual(foot(left))
    expect([[0.08, -0.06, 100], [0.38, 0.34, 100]]).toEqual(foot(right))
  })
  it('stays finite when a corner comes twice', () => {
    const parts = fenceParts({ ...fence, staerke: 0.2 }, slope)
    expect(parts.flatMap((p) => [...p.corners.flat(), ...p.uv.flat()]).every(Number.isFinite)).toBe(true)
  })
  it('gets longer pieces when it is long', () =>
    expect(fenceParts({ ...fence, verlauf: [[0, 0], [1000, 0]] }, slope)).toHaveLength(200))
})

describe('models of neighbours', () => {
  const footprint: Vec2[] = [[100, 0], [110, 0], [110, 8], [100, 8]]
  const at = (bezugspunkt: Vec2, drehung = 0) => {
    const result = parseHouse(JSON.stringify({ ...testHouse(), lage: { bezugspunkt, drehung, ok_eg_nn: 100 } }))
    if (!result.ok) throw new Error(result.errors.join())
    return result.value
  }
  it('stands on its footprint, within a metre', () => {
    expect(misplaced(at([100, 0]), footprint)).toBe(false)
    expect(misplaced(at([100.9, 0]), footprint)).toBe(false)
    expect(misplaced(at([110, 8], 180), footprint)).toBe(false)
  })
  it('is noticed when it stands elsewhere', () => {
    expect(misplaced(at([101.1, 0]), footprint)).toBe(true)
    expect(misplaced(at([100, 0], 180), footprint)).toBe(true)
  })
  it('may be smaller than its footprint', () => {
    expect(misplaced(at([110, 10]), [[100, 0], [140, 0], [140, 40], [100, 40]])).toBe(false)
  })
  it('is noticed when only an upper storey sticks out', () => {
    const house = at([100, 0])
    house.geschosse[1]!.umriss = [[0, 0], [12, 0], [12, 8], [0, 8]]
    expect(misplaced(house, footprint)).toBe(true)
  })
  it('leaves out what nobody sees from outside', () => {
    const raw = testHouse()
    Object.assign(raw.geschosse[0]!, { raeume: [{ id: 'r', name: 'Schlafzimmer', umriss: footprint, bodenaufbau: 'b' }] })
    raw.bodenaufbauten = [{ id: 'b', name: 'Parkett', schichten: [{ material: 'Eiche', dicke: 0.02 }] }]
    const result = parseModel(JSON.stringify(raw))
    expect(result.ok).toBe(true)
    expect(JSON.stringify(result)).not.toMatch(/Schlafzimmer|Parkett|Eiche/)
  })
  it('has at most 1000 parts to draw', () => {
    const line = { von: [1, 1] as [number, number], bis: [2, 1] as [number, number] }
    // 8 walls, 2 openings, 2 storeys, 16 steps.
    const with_ = (change: (h: ReturnType<typeof testHouse>) => void) => {
      const raw = testHouse()
      change(raw)
      return JSON.stringify(raw)
    }
    const many = (count: number) => Array.from({ length: count }, (_, i) => i)
    const walls = (count: number, rest = 0) => with_((h) => {
      h.geschosse[0]!.waende!.push(...many(count).map((i) => ({ id: `w${i}`, ...line, staerke: 0.1 })))
      h.aussen = { terrassen: many(rest).map((i) => ({ id: `t${i}`, name: 'T', umriss: footprint, hoehe_ok: 0 })), treppen: [], nebengebaeude: [] }
    })
    expect(parseModel(walls(150, 1000 - 28 - 150)).ok).toBe(true)
    expect(parseModel(walls(151, 1000 - 28 - 150))).toMatchObject({ ok: false, errors: [expect.stringMatching(/1000/)] })
    expect(parseHouse(walls(150, 1000)).ok).toBe(true)

    const outside = (change: object) => with_((h) => (h.aussen = { terrassen: [], treppen: [], nebengebaeude: [], ...change }))
    // Five garages with a post and 180 walls each, and one more.
    const garages = (count: number) => outside({ nebengebaeude: [...many(5).map(() => 180), count].map((walls, g) => ({
      id: `g${g}`, name: 'G', umriss: footprint, hoehe_ok: 0, hoehe: 2, waende: many(walls).map((i) => ({ id: `w${g}-${i}`, ...line, staerke: 0.1 })),
      stuetzen: [{ id: `s${g}`, ort: [0, 0] }],
    })) })
    expect(parseModel(garages(1000 - 28 - 5 * 182 - 2)).ok).toBe(true)
    expect(parseModel(garages(1000 - 28 - 5 * 182 - 1)).ok).toBe(false)
    // Each flight after a landing counts as well: 28 + 4 × 200 + 72 + 100.
    const flights = (first: number) => with_((h) => {
      const landing = { umriss: footprint, ...line, steigungen: 100 }
      const stair = { ...h.geschosse[0]!.treppen![0]!, steigungen: 100 }
      h.geschosse[0]!.treppen!.push(...many(4).map((i) => ({ ...stair, id: `x${i}`, podeste: [landing] })), { ...stair, id: 'last', steigungen: first, podeste: [landing] })
    })
    expect(parseModel(flights(72)).ok).toBe(true)
    expect(parseModel(flights(73)).ok).toBe(false)
    const stairs = (count: number) => outside({ treppen: many(count).map((i) => ({ id: `t${i}`, ...line, breite: 1, steigungen: 54, hoehe_von: 0, hoehe_bis: 1 })) })
    expect(parseModel(stairs(18)).ok).toBe(true) // 28 + 18 × 54
    expect(parseModel(stairs(19)).ok).toBe(false)
    const terraces = (count: number) => outside({ terrassen: many(count).map((i) => ({ id: `t${i}`, name: 'T', umriss: footprint, hoehe_ok: 0 })) })
    expect(parseModel(terraces(1000 - 28)).ok).toBe(true)
    expect(parseModel(terraces(1000 - 27)).ok).toBe(false)
  })
  const model = (change: object = {}) => ({ name: 'Nachbar', modell: 'haus.json', ...change })
  it('takes looks for its parts', () =>
    expect(parse((s) => (s.gebaeude = [model({ sockel: { textur: 'wiese' }, gauben: { farbe: '#ffffff' }, rahmen: '#111111', tueren: '#222222' })])).ok).toBe(true))
  it.each<[string, (s: any) => void, RegExp]>([
    ['unknown texture on a plinth', (s) => (s.gebaeude = [model({ sockel: { textur: 'x' } })]), /Textur „x“/],
    ['unknown texture on a dormer', (s) => (s.gebaeude = [model({ gauben: { textur: 'x' } })]), /Textur „x“/],
    ['unknown texture on a step', (s) => (s.stufen = [{ id: 'a', textur: 'x' }]), /Textur „x“/],
    ['more than 20 models', (s) => (s.gebaeude = Array.from({ length: 21 }, (_, i) => model({ name: `N${i}` }))), /höchstens 20/],
    ['the same building twice', (s) => (s.gebaeude = [model(), model()]), /„Nachbar“.*mehrfach/],
    ['the same step twice', (s) => (s.stufen = [{ id: 'a' }, { id: 'a' }]), /„a“.*mehrfach/],
  ])('refuses %s', (_, change, message) => {
    const result = parse(change)
    expect(result.ok ? '' : result.errors.join('\n')).toMatch(message)
  })
  it('accepts 20 models', () => expect(parse((s) => (s.gebaeude = Array.from({ length: 20 }, (_, i) => model({ name: `N${i}` })))).ok).toBe(true))
  it('names a look for a step that does not exist', () => {
    const surroundings = parse((s) => (s.stufen = [{ id: 'grube' }, { id: 'fehlt' }]))
    const plot = parsePlot(JSON.stringify({ ...testPlot(), gelaende_stufen: [{ id: 'grube', umriss: [[0, 0, 1], [1, 0, 1], [1, 1, 1]] }] }))
    if (!surroundings.ok || !plot.ok) throw new Error('invalid')
    expect(misfits(surroundings.value, plot.value)).toEqual([expect.stringMatching(/„fehlt“/)])
  })
})
