import { describe, expect, it } from 'vitest'
import { floorHints, floorLevels } from './floors.ts'
import { testHouse } from './testhouse.ts'
import { parseHouse } from './validate.ts'

const room = (id: string, bodenaufbau?: string) => ({ id, name: id.toUpperCase(), umriss: [[1, 1], [4, 1], [4, 4], [1, 4]], bodenaufbau })
const layer = (material: string, dicke: number, rohbau?: boolean) => ({ material, dicke, rohbau })
const screed = [layer('Parkett', 0.015), layer('Estrich', 0.065), layer('Dämmung', 0.12)]
/** The floor of the ground storey is 0.4 m thick, the one of the attic (at 3 m) 0.3 m. */
function house(schichten: object[], change: (h: any) => void = () => {}) {
  const raw: any = testHouse()
  raw.bodenaufbauten = [{ id: 'b', name: 'Boden', schichten }]
  raw.geschosse[0].raeume = [room('unten', 'b')]
  raw.geschosse[1].raeume = [room('oben', 'b')]
  change(raw)
  const result = parseHouse(JSON.stringify(raw))
  if (!result.ok) throw new Error(result.errors.join())
  return result.value
}
const levels = (...args: Parameters<typeof house>) => floorLevels(house(...args)).flatMap((s) => s.rooms)

const slab = (dicke: number) => layer('Decke', dicke, true)

describe('shell and finished height', () => {
  it('takes the layers above the slab off the finished floor, each storey from its own height', () => {
    expect(levels([...screed, slab(0.1)])).toMatchObject([
      { id: 'unten', name: 'UNTEN', floor: 'Boden', finished: 0, shell: expect.closeTo(-0.2, 9), thickness: expect.closeTo(0.3, 9), reason: null },
      { id: 'oben', finished: 3, shell: expect.closeTo(2.8, 9), reason: null },
    ])
  })
  it('does not mind layers below the slab', () => {
    // 0.2 + 0.2 m fill the floor of 0.4 m; the insulation lies below it.
    const [ground] = levels([...screed, slab(0.2), layer('Dämmung', 0.1)])
    expect(ground).toMatchObject({ shell: expect.closeTo(-0.2, 9), thickness: expect.closeTo(0.5, 9), reason: null })
  })
  it('takes the first of several marked layers', () => {
    expect(levels([layer('Estrich', 0.1), layer('Aufbeton', 0.05, true), slab(0.15)])[1]!.shell).toBeCloseTo(2.9, 9)
  })
  it('knows a raw floor without anything on it', () => {
    expect(levels([slab(0.2)])[1]).toMatchObject({ finished: 3, shell: 3, reason: null })
  })
  it('gives every room its own build-up', () => {
    const [ground] = floorLevels(house([...screed, slab(0.1)], (h) => {
      h.bodenaufbauten.push({ id: 'f', name: 'Fliesen', schichten: [layer('Fliesen', 0.01), slab(0.2)] })
      h.geschosse[0].raeume = [room('bad', 'f'), room('unten', 'b')]
    }))
    expect(ground!.rooms).toMatchObject([
      { id: 'bad', floor: 'Fliesen', thickness: expect.closeTo(0.21, 9), shell: expect.closeTo(-0.01, 9) },
      { id: 'unten', floor: 'Boden', thickness: expect.closeTo(0.3, 9), shell: expect.closeTo(-0.2, 9) },
    ])
  })
  it('is unknown without a build-up', () => {
    const [ground] = levels(screed, (h) => delete h.geschosse[0].raeume[0].bodenaufbau)
    expect(ground).toMatchObject({ floor: null, layers: [], thickness: null, finished: 0, shell: null, reason: expect.stringMatching(/kein Bodenaufbau/) })
  })
  it('is unknown when no layer is marked as slab, however thin the build-up is', () => {
    for (const layers of [screed, [...screed, layer('Stahlbetondecke', 0.15)]]) {
      expect(levels(layers)[0]).toMatchObject({ shell: null, reason: expect.stringMatching(/rohbau/) })
    }
  })
  it('is unknown when the build-up does not fit into the floor', () => {
    // 0.35 m: fits into the 0.4 m below the ground floor, not into the 0.3 m below the attic.
    const [ground, attic] = levels([...screed, slab(0.15)])
    expect(ground).toMatchObject({ shell: expect.closeTo(-0.2, 9), reason: null })
    expect(attic).toMatchObject({ finished: 3, shell: null, reason: expect.stringMatching(/dicker/) })
  })
  it('gives the layers from top to bottom', () => {
    expect(levels([...screed, slab(0.1)])[0]!.layers).toEqual([
      { material: 'Parkett', dicke: 0.015, rohbau: false }, { material: 'Estrich', dicke: 0.065, rohbau: false },
      { material: 'Dämmung', dicke: 0.12, rohbau: false }, { material: 'Decke', dicke: 0.1, rohbau: true },
    ])
  })
  it('keeps storeys without rooms', () => {
    expect(floorLevels(house(screed, (h) => (h.geschosse[1].raeume = []))).map((s) => [s.name, s.rooms.length])).toEqual([['Erdgeschoss', 1], ['Dachgeschoss', 0]])
  })
})

describe('hints', () => {
  const report = (...args: Parameters<typeof house>) => floorHints(house(...args))
  it('name a build-up that is too thick once per storey', () => {
    const twice = (h: any) => h.geschosse[1].raeume.push(room('zwei', 'b'))
    expect(report([...screed, slab(0.15)], twice)).toEqual([expect.stringMatching(/^Dachgeschoss: .*„Boden“.*0,35 m.*0,30 m/)])
    expect(report([...screed, slab(0.25)])).toHaveLength(2)
  })
  it('name only the one of two that is too thick', () => {
    expect(report([...screed, slab(0.1)], (h) => {
      h.bodenaufbauten.unshift({ id: 'f', name: 'Dick', schichten: [slab(0.5)] })
      h.geschosse[0].raeume.push(room('bad', 'f'))
    })).toEqual([expect.stringMatching(/^Erdgeschoss: .*„Dick“/)])
  })
  it('allow half a millimetre, and do not count layers below the slab', () => {
    // 0.1 + 0.2 is a little more than 0.3 for the computer.
    expect(report([layer('Estrich', 0.1), slab(0.2)])).toEqual([])
    expect(report([layer('Estrich', 0.1), slab(0.2004)])).toEqual([])
    expect(report([layer('Estrich', 0.1), slab(0.201)])).toHaveLength(1)
    expect(report([layer('Estrich', 0.1), slab(0.2), layer('Dämmung', 0.1)])).toEqual([])
    expect(report([layer('Estrich', 0.1), slab(0.25), layer('Dämmung', 0.1)])).toEqual([expect.stringMatching(/0,35 m/)])
  })
  it('count down to the last marked layer, and all layers without a mark', () => {
    expect(report([layer('Estrich', 0.1), layer('Aufbeton', 0.1, true), slab(0.15)])).toEqual([expect.stringMatching(/^Dachgeschoss: .*0,35 m/)])
    expect(report([layer('Estrich', 0.35)])).toEqual([expect.stringMatching(/^Dachgeschoss: .*0,35 m/), expect.stringMatching(/rohbau/)])
  })
  it('ask for the slab, and for the order when it lies on top', () => {
    expect(report(screed)).toEqual([expect.stringMatching(/„Boden“.*rohbau/)])
    expect(report([slab(0.1), layer('Estrich', 0.06)])).toEqual([expect.stringMatching(/„Boden“.*von oben nach unten/)])
    expect(report([slab(0.1)])).toEqual([])
  })
  it('do not look at build-ups no room uses', () => {
    expect(report([...screed, layer('Decke', 0.5)], (h) => h.geschosse.forEach((g: any) => (g.raeume = [])))).toEqual([])
  })
})
