import { expect, it } from 'vitest'
import { hints, stairFeet } from './hints.ts'
import { testHouse, testPlot } from './testhouse.ts'
import { parseHouse, parsePlot } from './validate.ts'
import { createWorld } from './walk.ts'

function world(change: (h: any) => void = () => {}) {
  const raw = testHouse()
  change(raw)
  const house = parseHouse(JSON.stringify(raw))
  const plot = parsePlot(JSON.stringify(testPlot()))
  if (!house.ok || !plot.ok) throw new Error(JSON.stringify([house, plot]))
  return createWorld(plot.value, house.value)
}
const found = (change?: (h: any) => void) => hints(world(change)).join('\n')
const room = (umriss: number[][]) => [{ id: 'raum', name: 'Raum', umriss }]

it('has nothing to say about a sound house', () => {
  expect(found((h) => (h.geschosse[0].raeume = room([[0.3, 0.3], [9.7, 0.3], [9.7, 7.7], [0.3, 7.7]])))).toBe('')
})

it.each<[string, (h: any) => void, RegExp]>([
  ['an outer wall left behind', (h) => Object.assign(h.geschosse[0], { umriss: [[-1, 0], [10, 0], [10, 8], [-1, 8]] }), /Erdgeschoss.*Außenkante.*ohne Wand/],
  ['a wall across a stair', (h) => h.geschosse[0].waende.push({ id: 'quer', von: [4, 0.3], bis: [4, 7.7], staerke: 0.1 }), /„quer“.*„treppe“/],
  ['an attic wall across a stair', (h) => h.geschosse[1].waende.push({ id: 'oben', von: [4, 0.3], bis: [4, 7.7], staerke: 0.1 }), /„oben“.*„treppe“/],
  ['a wall right behind the stair top', (h) => h.geschosse[1].waende.push({ id: 'eng', von: [6.3, 0.3], bis: [6.3, 7.7], staerke: 0.1 }), /„treppe“ oben.*0,25 m/],
  ['a wall right before the stair', (h) => h.geschosse[0].waende.push({ id: 'eng', von: [1.7, 0.3], bis: [1.7, 7.7], staerke: 0.1 }), /„treppe“ unten.*0,25 m/],
  ['a room reaching into a wall', (h) => (h.geschosse[0].raeume = room([[0.1, 0.3], [9.7, 0.3], [9.7, 7.7], [0.1, 7.7]])), /„raum“.*Wand „eg-w“/],
  ['an outside stair above the ground', (h) => (h.aussen = { treppen: [{ id: 'frei', von: [4.5, -3], bis: [4.5, 0], breite: 1, steigungen: 3, hoehe_von: 0.7, hoehe_bis: 1 }] }), /„frei“.*1,00 m über/],
  ['a door high above the ground', (h) => (h.lage.ok_eg_nn = 101), /„tuer“.*1,30 m unter/],
  ['a door just too high to climb back', (h) => (h.lage.ok_eg_nn = 100.4), /„tuer“.*0,70 m unter/],
  ['a door against soil', (h) => (h.lage.ok_eg_nn = 98.7), /„tuer“.*1,00 m über/],
])('mentions %s', (_, change, message) => expect(found(change)).toMatch(message))

it('lets a door in a wall beside the stair be', () => {
  const change = (h: any) => {
    h.geschosse[0].waende.push({ id: 'quer', von: [4, 0.3], bis: [4, 7.7], staerke: 0.1 })
    h.geschosse[0].oeffnungen.push({ id: 'frei', wand: 'quer', art: 'durchgang', abstand: 5, breite: 1.4, hoehe: 2.7 })
  }
  expect(found(change)).toBe('')
})

it('accepts a stair that starts on a terrace', () => {
  const change = (h: any) => {
    h.lage.ok_eg_nn = 101
    h.aussen = {
      terrassen: [{ id: 't', name: 'T', umriss: [[3, -4], [7, -4], [7, 0], [3, 0]], hoehe_ok: -0.5 }],
      treppen: [{ id: 's', von: [4.5, -1.5], bis: [4.5, 0], breite: 1, steigungen: 3, hoehe_von: -0.5, hoehe_bis: 0 }],
    }
  }
  expect(found(change)).not.toMatch(/Außentreppe/)
})

it('tells the ground height at the foot of outside stairs', () => {
  const w = world((h) => (h.aussen = { treppen: [{ id: 's', von: [4.5, -3], bis: [4.5, 0], breite: 1, steigungen: 3, hoehe_von: -0.3, hoehe_bis: 0 }] }))
  expect(stairFeet(w)).toEqual([{ id: 's', bottom: -0.3, ground: expect.closeTo(-0.3) }])
})

it('sees furniture in front of a door in a dormer', () => {
  const change = (place: number, along = 5) => (h: any) => {
    h.dach.gauben = [{ id: 'gaube', seite: 'klein', abstand: 3, breite: 4, zurueck: 1, hoehe: 2.3, wandstaerke: 0.2, bis_boden: true }]
    h.geschosse[1].oeffnungen = [{ id: 'austritt', wand: 'gaube', art: 'tuer', abstand: 1.5, breite: 1, hoehe: 2 }]
    h.geschosse[1].moebel = [{ id: 'kiste', name: 'Kiste', art: 'block', ort: [along, place], breite: 0.5, tiefe: 0.4, hoehe: 0.7 }]
  }
  expect(found(change(1.5))).toMatch(/„kiste“.*„austritt“/)
  expect(found(change(3))).not.toMatch(/kiste/)
  // In the doorway it stands in no wall, beside it it does.
  expect(found(change(1.1))).not.toMatch(/„kiste“.*Wand „gaube“/)
  expect(found(change(1.1, 3.8))).toMatch(/„kiste“.*Wand „gaube“/)
})

it('sees furniture above the landing of a stair', () => {
  const change = (x: number) => (h: any) => {
    Object.assign(h.geschosse[0].treppen[0], { von: [2, 6], bis: [4, 6], steigungen: 8, podeste: [{ umriss: [[4, 4.5], [5, 4.5], [5, 6.5], [4, 6.5]], von: [4, 5], bis: [2, 5], steigungen: 8 }] })
    h.geschosse[1].moebel = [{ id: 'kiste', name: 'Kiste', art: 'block', ort: [x, 5], breite: 0.5, tiefe: 0.4, hoehe: 0.7 }]
  }
  expect(found(change(4.5))).toMatch(/„kiste“.*„treppe“/)
  expect(found(change(6))).not.toMatch(/kiste/)
})
