import { describe, expect, it } from 'vitest'
import { floorLevels, thickFloors } from './floors.ts'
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

describe('shell and finished height', () => {
  it('takes the layers off the finished floor, each storey from its own height', () => {
    expect(levels(screed)).toMatchObject([
      { id: 'unten', name: 'UNTEN', floor: 'Boden', finished: 0, shell: expect.closeTo(-0.2, 9), thickness: expect.closeTo(0.2, 9), reason: null },
      { id: 'oben', finished: 3, shell: expect.closeTo(2.8, 9), reason: null },
    ])
  })
  it('counts only the layers above a marked slab', () => {
    const [ground] = levels([...screed, layer('Bodenplatte', 0.15, true), layer('Dämmung', 0.05)])
    expect(ground).toMatchObject({ shell: expect.closeTo(-0.2, 9), thickness: expect.closeTo(0.4, 9), reason: null })
  })
  it('takes the first of several marked layers', () => {
    expect(levels([layer('Estrich', 0.1), layer('Aufbeton', 0.05, true), layer('Decke', 0.15, true)])[1]!.shell).toBeCloseTo(2.9, 9)
  })
  it('knows a raw floor without anything on it', () => {
    expect(levels([layer('Sichtbeton', 0.2, true)])[1]).toMatchObject({ finished: 3, shell: 3, reason: null })
  })
  it('is unknown without a build-up', () => {
    const [ground] = levels(screed, (h) => delete h.geschosse[0].raeume[0].bodenaufbau)
    expect(ground).toMatchObject({ floor: null, layers: [], thickness: null, finished: 0, shell: null, reason: expect.stringMatching(/kein Bodenaufbau/) })
  })
  it('is unclear when unmarked layers leave nothing for a slab', () => {
    // 0.4 m of layers: exactly the floor below, too much for the one above.
    const [ground, attic] = levels([...screed, layer('Bodenplatte', 0.2)])
    expect(ground).toMatchObject({ shell: null, reason: expect.stringMatching(/rohbau/) })
    expect(attic).toMatchObject({ shell: null, reason: expect.stringMatching(/dicker/) })
    // Half a millimetre is rounding, one is a slab nobody would build, but it is what the file says.
    expect(levels([...screed, layer('Bodenplatte', 0.1996)])[0]!.shell).toBeNull()
    expect(levels([...screed, layer('Bodenplatte', 0.199)])[0]!.shell).toBeCloseTo(-0.399, 9)
  })
  it('gives the layers from top to bottom', () => {
    expect(levels([...screed, layer('Decke', 0.1, true)])[0]!.layers).toEqual([
      { material: 'Parkett', dicke: 0.015, rohbau: false }, { material: 'Estrich', dicke: 0.065, rohbau: false },
      { material: 'Dämmung', dicke: 0.12, rohbau: false }, { material: 'Decke', dicke: 0.1, rohbau: true },
    ])
  })
  it('keeps storeys without rooms', () => {
    expect(floorLevels(house(screed, (h) => (h.geschosse[1].raeume = []))).map((s) => [s.name, s.rooms.length])).toEqual([['Erdgeschoss', 1], ['Dachgeschoss', 0]])
  })
})

describe('build-up thicker than the floor', () => {
  const report = (...args: Parameters<typeof house>) => thickFloors(house(...args))
  it('is reported once per storey', () => {
    const twice = (h: any) => h.geschosse[1].raeume.push(room('zwei', 'b'))
    expect(report([...screed, layer('Decke', 0.15, true)], twice)).toEqual([expect.stringMatching(/^Dachgeschoss: .*„Boden“.*0,35 m.*0,30 m/)])
    expect(report([...screed, layer('Decke', 0.25)])).toHaveLength(2)
  })
  it('is not reported when it just fits', () => {
    // 0.1 + 0.2 is a little more than 0.3 for the computer.
    expect(report([layer('Estrich', 0.1), layer('Decke', 0.2, true)])).toEqual([])
    expect(report([layer('Estrich', 0.1), layer('Decke', 0.2004, true)])).toEqual([])
    expect(report([layer('Estrich', 0.1), layer('Decke', 0.201, true)])).toHaveLength(1)
  })
  it('does not look at build-ups no room uses', () => {
    expect(report([...screed, layer('Decke', 0.5)], (h) => h.geschosse.forEach((g: any) => (g.raeume = [])))).toEqual([])
  })
})
