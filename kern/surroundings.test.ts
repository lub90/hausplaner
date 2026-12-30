import { describe, expect, it } from 'vitest'
import type { Vec2 } from './plane.ts'
import { gable, runAlong, misfits } from './surroundings.ts'
import { testPlot } from './testhouse.ts'
import { parsePlot, parseSurroundings } from './validate.ts'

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
    ['unknown texture on a side', (s) => (s.gebaeude[0].seiten[0].textur = 'x'), /Textur „x“/],
    ['unknown texture on a roof', (s) => (s.gebaeude[0].dach.textur = 'x'), /Textur „x“/],
    ['area without extent', (s) => (s.flaechen[0].umriss = [[0, 0], [1, 0], [2, 0]]), /„weg“ hat keine Fläche/],
    ['fence without length', (s) => (s.zaeune[0].verlauf = [[1, 1], [1, 1]]), /„zaun“ hat keine Länge/],
    ['colour that is no colour', (s) => (s.boden.farbe = 'red;}'), /boden\.farbe/],
    ['texture without size', (s) => (s.texturen[0].breite = 0), /breite/],
  ])('refuses %s', (_, change, message) => {
    const result = parse(change)
    expect(result.ok ? '' : result.errors.join('\n')).toMatch(message)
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
    expect(check((s) => (s.gebaeude[0].seiten[0].kante = 5))).toEqual([expect.stringMatching(/Kante 5/)])
    plot.value.nachbargebaeude[0]!.hoehe_m = 2
    expect(check()).toEqual([expect.stringMatching(/Traufe/)])
    plot.value.nachbargebaeude[0]!.hoehe_m = 2.1
    expect(check((s) => (s.gebaeude[0].dach.first_kante = 5))).toEqual([expect.stringMatching(/Kante 5/)])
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
