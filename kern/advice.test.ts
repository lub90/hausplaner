import { describe, expect, it } from 'vitest'
import { advise, type Advice, type Topic } from './advice.ts'
import { testHouse, testPlot } from './testhouse.ts'
import { parseHouse, parsePlot } from './validate.ts'
import { createWorld } from './walk.ts'

type Input = ReturnType<typeof testHouse>

/** Ground floor of the test house, split into a south and a north room of 9.4 × 3.6 m. */
function house(change: (input: Input) => void = () => {}) {
  const input = testHouse()
  const eg = input.geschosse[0]!
  eg.waende!.push({ id: 'innen', von: [0.3, 4], bis: [9.7, 4], staerke: 0.2, tragend: 'nein' })
  eg.oeffnungen!.push({ id: 'innentuer', wand: 'innen', art: 'tuer', abstand: 1, breite: 0.8, hoehe: 2 })
  eg.raeume = [
    { id: 'sued', name: 'Süd', umriss: [[0.3, 0.3], [9.7, 0.3], [9.7, 3.9], [0.3, 3.9]] },
    { id: 'nord', name: 'Nord', umriss: [[0.3, 4.1], [9.7, 4.1], [9.7, 7.7], [0.3, 7.7]] },
  ]
  input.geschosse[1]!.raeume = [{ id: 'oben', name: 'Oben', umriss: [[0.3, 0.3], [9.7, 0.3], [9.7, 7.7], [0.3, 7.7]] }]
  change(input)
  return input
}

/** Another house in place of the test house's ground floor: only an outline. */
const bareGround = (umriss: [number, number][]) => (h: Input) => {
  Object.assign(eg(h), { umriss, waende: [], oeffnungen: [], raeume: [], treppen: [] })
}

function parsed(input: Input) {
  const result = parseHouse(JSON.stringify(input))
  if (!result.ok) throw new Error(result.errors.join('\n'))
  return result.value
}

function plot(change: (input: ReturnType<typeof testPlot>) => void = () => {}) {
  const input = testPlot()
  change(input)
  const result = parsePlot(JSON.stringify(input))
  if (!result.ok) throw new Error(result.errors.join('\n'))
  return result.value
}

const all = (change?: (input: Input) => void) => advise(parsed(house(change)), null)
const at = (list: Advice[], topic: Topic, id: string | null) => list.filter((a) => a.topic === topic && a.id === id).map((a) => [a.kind, a.text])
const eg = (input: Input) => input.geschosse[0]!
const dg = (input: Input) => input.geschosse[1]!
const opening = (input: Input, id: string) => eg(input).oeffnungen!.find((o) => o.id === id)!

describe('place', () => {
  /** As many different entries as fit into one house. */
  const rich = (h: Input) => {
    h.aussen = { treppen: [{ id: 'garten', von: [5, -4], bis: [5, -1], breite: 0.6, steigungen: 4, hoehe_von: -1.7, hoehe_bis: 0 }] }
    opening(h, 'innentuer').breite = 0.7
    Object.assign(opening(h, 'fenster'), { abstand: 6, breite: 2.6 })
    eg(h).umriss = [[0, 0], [10, 0], [10, 7.9], [0, 7.9]]
    dg(h).waende!.push({ id: 'oben-innen', von: [0.3, 4], bis: [9.7, 4], staerke: 0.2, tragend: 'ja' })
  }
  const list = advise(parsed(house(rich)), createWorld(plot((p) => (p.gelaende_hoehenpunkte = [[-20, -20, 90], [30, -20, 110], [30, 30, 110], [-20, 30, 90]])), parsed(house(rich))))

  it.each([
    ['sued', 'Süd'], ['innentuer', 'Tür innentuer'], ['fenster', 'Fenster fenster'], ['treppe', 'Treppe treppe'],
    ['garten', 'Außentreppe garten'], ['oben-innen', 'Wand oben-innen'], ['dg', 'Dachgeschoss'], [null, 'Haus'],
  ])('of %s is %s', (id, place) => {
    const places = list.filter((a) => a.id === id).map((a) => a.place)
    expect(new Set(places)).toEqual(new Set([place]))
  })

  it('always leads to a part of the house', () => {
    const inHouse = JSON.stringify(house(rich))
    for (const { id, place } of list) {
      expect(place).not.toBe('')
      if (id !== null) expect(inHouse).toContain(`"id":"${id}"`)
    }
  })

  it('never comes with a claim that something is permitted or sound', () => {
    expect(list.filter((a) => a.kind === 'hinweis').length).toBeGreaterThan(8)
    for (const { text } of [...list, ...all((h) => (h.dach = null))]) expect(text).not.toMatch(/zulässig|erlaubt|genehmig|standsicher|eingehalten|verletzt/i)
    expect(new Set(list.map((a) => a.topic))).toEqual(new Set(['aufteilung', 'tageslicht', 'stauraum', 'kosten']))
  })
})

describe('layout', () => {
  it('names area, size and doors of every room', () => {
    const list = all()
    expect(at(list, 'aufteilung', 'sued')).toEqual([['wert', '33,84 m², 9,40 × 3,60 m. Türen und Durchgänge: 2 (nach draußen, Nord).']])
    // Without the 4 m² of the stair.
    expect(at(list, 'aufteilung', 'nord')).toEqual([['wert', '29,84 m², 9,40 × 3,60 m. Türen und Durchgänge: 1 (Süd). Treppen: 1.']])
    expect(at(list, 'aufteilung', 'oben')[0]![1]).toContain('Treppen: 1.')
    expect(list.find((a) => a.id === 'sued')!.place).toBe('Süd')
  })

  it('names no size for a room that is no rectangle', () => {
    const list = all((h) => (eg(h).raeume![0]!.umriss = [[0.3, 0.3], [9.7, 0.3], [9.7, 3.9], [5, 3.9], [5, 2], [0.3, 2]]))
    expect(at(list, 'aufteilung', 'sued')[0]![1]).toMatch(/^24,91 m²\. /)
  })

  it('points out a room that nothing leads into', () => {
    const list = all((h) => (eg(h).oeffnungen = eg(h).oeffnungen!.filter((o) => o.id === 'fenster')))
    expect(at(list, 'aufteilung', 'sued')).toContainEqual(['hinweis', 'In diesen Raum führt weder eine Tür noch ein Durchgang noch eine Treppe.'])
    // The stair leads into the other one.
    expect(at(list, 'aufteilung', 'nord').map(([kind]) => kind)).toEqual(['wert'])
  })

  it('says when a door leads to a place without a room', () => {
    const list = all((h) => eg(h).raeume!.pop())
    expect(at(list, 'aufteilung', 'sued')[0]![1]).toContain('(nach draußen, Bereich ohne Raum)')
  })

  it.each([[0.8, 0], [0.79, 1]])('judges a door of %f m', (breite, hints) => {
    const list = all((h) => (opening(h, 'innentuer').breite = breite))
    expect(at(list, 'aufteilung', 'innentuer')).toHaveLength(hints)
  })

  it('names the narrow door with its width and the limit', () => {
    const list = all((h) => (opening(h, 'innentuer').breite = 0.7))
    expect(at(list, 'aufteilung', 'innentuer')).toEqual([['hinweis', 'Die Öffnung ist 0,70 m breit. Als Faustwert gelten mindestens 0,80 m.']])
    // A window that narrow is no way through.
    expect(at(all((h) => (opening(h, 'fenster').breite = 0.7)), 'aufteilung', 'fenster')).toEqual([])
  })

  it('finds rooms and the outside at walls in any direction', () => {
    const list = all((h) => {
      eg(h).waende![4] = { id: 'innen', von: [0.3, 0.3], bis: [7.7, 7.7], staerke: 0.2 }
      eg(h).raeume = [
        { id: 'rechts', name: 'Rechts', umriss: [[0.5, 0.3], [9.7, 0.3], [9.7, 7.7], [7.9, 7.7]] },
        { id: 'links', name: 'Links', umriss: [[0.3, 0.5], [7.5, 7.7], [0.3, 7.7]] },
      ]
      eg(h).oeffnungen!.push(
        { id: 'west', wand: 'eg-w', art: 'tuer', abstand: 1, breite: 1, hoehe: 2 },
        { id: 'ost', wand: 'eg-o', art: 'fenster', abstand: 1, breite: 1, hoehe: 1, bruestung: 1 },
      )
    })
    expect(at(list, 'aufteilung', 'rechts')[0]![1]).toContain('2 (nach draußen, Links)')
    expect(at(list, 'aufteilung', 'links')[0]![1]).toContain('2 (Rechts, nach draußen)')
    // 3.30 m² in the south and 1 m² in the east.
    expect(at(list, 'tageslicht', 'rechts')[0]![1]).toContain('Fensterfläche 4,30 m²')
    expect(at(list, 'tageslicht', 'links')).toEqual([['fehlt', expect.stringContaining('nur 2,00 m² Außentüren')]])
  })

  it('names what makes the rooms of a storey unclear', () => {
    const none = all((h) => (eg(h).raeume = []))
    expect(at(none, 'aufteilung', 'eg')).toEqual([['fehlt', 'Erdgeschoss: Es sind keine Räume eingetragen.']])
    expect(none.find((a) => a.topic === 'aufteilung' && a.id === 'eg')!.place).toBe('Erdgeschoss')
    const outside = all((h) => (eg(h).raeume![1]!.umriss = [[0.3, 4.1], [10.5, 4.1], [10.5, 7.7], [0.3, 7.7]]))
    expect(at(outside, 'aufteilung', 'eg')).toEqual([['fehlt', 'Erdgeschoss: Räume ragen über den Umriss des Geschosses hinaus.']])
    const list = all((h) => (eg(h).raeume![1]!.umriss = [[0.3, 3], [9.7, 3], [9.7, 7.7], [0.3, 7.7]]))
    expect(at(list, 'aufteilung', 'eg')).toEqual([['fehlt', 'Erdgeschoss: Räume überdecken sich.']])
    // What concerns a single room is named once, under storage.
    expect(at(all((h) => (h.dach = null)), 'aufteilung', 'dg')).toEqual([])
  })

  it('measures stairs', () => {
    // 3 m in 16 risers over 4 m.
    expect(at(all(), 'aufteilung', 'treppe')).toEqual([['wert', 'Steigung 18,8 cm, Auftritt 25,0 cm, Breite 1,00 m. Schrittmaß 62,5 cm.']])
  })

  it.each([
    ['too long a step', 12, 1, ['Schrittmaß 83,3 cm. Als Faustwert gelten 59 bis 65 cm.', 'Steigung 25,0 cm. Als Faustwert gelten höchstens 20 cm.']],
    ['too short a step', 18, 1, ['Schrittmaß 55,6 cm. Als Faustwert gelten 59 bis 65 cm.']],
    ['a narrow stair', 16, 0.79, ['Breite 0,79 m. Als Faustwert gelten mindestens 0,80 m.']],
  ])('points out %s', (_, steigungen, breite, texts) => {
    const list = all((h) => Object.assign(eg(h).treppen![0]!, { steigungen, breite }))
    expect(at(list, 'aufteilung', 'treppe').filter(([kind]) => kind === 'hinweis').map(([, text]) => text)).toEqual(texts)
  })

  it('accepts a stair of exactly 0.80 m', () => {
    expect(at(all((h) => (eg(h).treppen![0]!.breite = 0.8)), 'aufteilung', 'treppe').map(([kind]) => kind)).toEqual(['wert'])
  })

  // 3 m in 16 risers of 18.75 cm.
  it.each([[0.585, 1], [0.59, 0], [0.65, 0], [0.655, 1]])('judges a step of %f m', (step, hints) => {
    const list = all((h) => (eg(h).treppen![0]!.bis = [2 + 16 * (step - 0.375), 6]))
    expect(at(list, 'aufteilung', 'treppe').filter(([, text]) => text!.startsWith('Schrittmaß'))).toHaveLength(hints)
  })

  it.each([[3, 0], [3.01, 1]])('judges risers up to %f m in 15 steps', (hoehe_ok, hints) => {
    const list = all((h) => {
      eg(h).treppen![0]!.steigungen = 15
      dg(h).hoehe_ok = hoehe_ok
    })
    expect(at(list, 'aufteilung', 'treppe').filter(([, text]) => text!.includes('höchstens 20 cm'))).toHaveLength(hints)
  })

  it('measures an outside stair that leads down', () => {
    const list = all((h) => (h.aussen = { treppen: [{ id: 'garten', von: [5, -4], bis: [5, -1], breite: 1, steigungen: 10, hoehe_von: 0, hoehe_bis: -1.7 }] }))
    expect(at(list, 'aufteilung', 'garten')).toEqual([['wert', 'Steigung 17,0 cm, Auftritt 30,0 cm, Breite 1,00 m. Schrittmaß 64,0 cm.']])
  })

  it('measures outside stairs as well', () => {
    const list = all((h) => (h.aussen = { treppen: [{ id: 'garten', von: [5, -4], bis: [5, -1], breite: 1, steigungen: 10, hoehe_von: -1.7, hoehe_bis: 0 }] }))
    expect(at(list, 'aufteilung', 'garten')).toEqual([['wert', 'Steigung 17,0 cm, Auftritt 30,0 cm, Breite 1,00 m. Schrittmaß 64,0 cm.']])
  })
})

describe('daylight', () => {
  const share = (list: Advice[], id: string) => at(list, 'tageslicht', id)[0]
  /** Only the window, so no door makes the result unclear. */
  const windowOnly = (breite: number, hoehe: number) => (h: Input) => {
    eg(h).oeffnungen = eg(h).oeffnungen!.filter((o) => o.id !== 'tuer')
    Object.assign(opening(h, 'fenster'), { breite, hoehe, abstand: 3 })
  }

  it('compares windows with the floor area', () => {
    // 1/8 of 33.84 m² are 4.23 m².
    expect(share(all(windowOnly(2.115, 2)), 'sued')).toEqual(['wert', 'Fensterfläche 4,23 m², das sind 12,5 % der Raumfläche (33,84 m²).'])
    expect(share(all(windowOnly(2, 2)), 'sued')).toEqual(['hinweis', 'Fensterfläche 4,00 m², das sind 11,8 % der Raumfläche (33,84 m²). Als Faustwert gilt mindestens ein Achtel (12,5 %).'])
  })

  it('leaves it open when only the glazing of an outside door decides', () => {
    // 3.30 m² of window, with the door 5.40 m².
    expect(share(all(), 'sued')).toEqual([
      'fehlt',
      'Fensterfläche 3,30 m², das sind 9,8 % der Raumfläche (33,84 m²). Mit 2,10 m² Außentüren wären es 16,0 %. Ob sie verglast sind, steht nicht im Modell. Als Faustwert gilt mindestens ein Achtel (12,5 %).',
    ])
    // Too little even with a glazed door.
    expect(share(all((h) => (opening(h, 'fenster').hoehe = 0.5)), 'sued')![0]).toBe('hinweis')
  })

  it('names rooms without a window', () => {
    expect(at(all(), 'tageslicht', 'nord')).toEqual([['hinweis', 'Der Raum hat kein Fenster nach draußen.']])
    const doorOnly = all((h) => (eg(h).oeffnungen = eg(h).oeffnungen!.filter((o) => o.id !== 'fenster')))
    expect(at(doorOnly, 'tageslicht', 'sued')).toEqual([['fehlt', 'Der Raum hat kein Fenster, nur 2,10 m² Außentüren. Ob sie verglast sind, steht nicht im Modell.']])
  })

  it('does not count a window between two rooms', () => {
    const list = all((h) => eg(h).oeffnungen!.push({ id: 'innenfenster', wand: 'innen', art: 'fenster', abstand: 5, breite: 2, hoehe: 1, bruestung: 1 }))
    expect(at(list, 'tageslicht', 'nord')).toEqual([['hinweis', 'Der Raum hat kein Fenster nach draußen.']])
  })

  it('splits a window that serves two rooms', () => {
    const list = all((h) => {
      eg(h).oeffnungen = [{ id: 'breit', wand: 'eg-s', art: 'fenster', abstand: 3.85, breite: 4, hoehe: 1 }]
      // The window runs from x = 4 to 8.
      eg(h).raeume = [
        { id: 'west', name: 'West', umriss: [[0.3, 0.3], [5, 0.3], [5, 3.9], [0.3, 3.9]] },
        { id: 'ost', name: 'Ost', umriss: [[5, 0.3], [9.7, 0.3], [9.7, 3.9], [5, 3.9]] },
      ]
    })
    expect(share(list, 'west')![1]).toContain('Fensterfläche 1,00 m²')
    expect(share(list, 'ost')![1]).toContain('Fensterfläche 3,00 m²')
  })

  it('counts a window whose middle lies between two rooms', () => {
    const list = all((h) => {
      // From x = 4 to 8 with a gap from 5.9 to 6.1.
      eg(h).oeffnungen = [{ id: 'breit', wand: 'eg-s', art: 'fenster', abstand: 3.85, breite: 4, hoehe: 1 }]
      eg(h).raeume = [
        { id: 'west', name: 'West', umriss: [[0.3, 0.3], [5.9, 0.3], [5.9, 3.9], [0.3, 3.9]] },
        { id: 'ost', name: 'Ost', umriss: [[6.1, 0.3], [9.7, 0.3], [9.7, 3.9], [6.1, 3.9]] },
      ]
    })
    expect(at(list, 'tageslicht', 'breit')).toEqual([])
    expect(share(list, 'west')![1]).toContain('Fensterfläche 1,90 m²')
  })

  it('splits a window in a wall along y as well', () => {
    const list = all((h) => {
      // From y = 1.15 to 5.15; the rooms meet at y = 4.
      eg(h).oeffnungen = [{ id: 'breit', wand: 'eg-o', art: 'fenster', abstand: 1, breite: 4, hoehe: 1 }]
      eg(h).raeume = [
        { id: 'sued', name: 'Süd', umriss: [[0.3, 0.3], [9.7, 0.3], [9.7, 4], [0.3, 4]] },
        { id: 'nord', name: 'Nord', umriss: [[0.3, 4], [9.7, 4], [9.7, 7.7], [0.3, 7.7]] },
      ]
    })
    expect(share(list, 'sued')![1]).toContain('Fensterfläche 2,85 m²')
    expect(share(list, 'nord')![1]).toContain('Fensterfläche 1,15 m²')
  })

  it('counts only the part of a window that leads outside', () => {
    const list = all((h) => {
      // The storey goes on in front of the wall up to x = 5; the window runs from x = 4 to 8.
      eg(h).umriss = [[0, -3], [5, -3], [5, 0], [10, 0], [10, 8], [0, 8]]
      eg(h).oeffnungen = [{ id: 'breit', wand: 'eg-s', art: 'fenster', abstand: 3.85, breite: 4, hoehe: 1 }]
    })
    expect(share(list, 'sued')![1]).toContain('Fensterfläche 3,00 m²')
  })

  it('names a window that belongs to no room', () => {
    const list = all((h) => (eg(h).raeume = []))
    expect(at(list, 'tageslicht', 'fenster')).toEqual([['fehlt', 'Das Fenster gehört zu keinem Raum und zählt deshalb nirgends mit.']])
    const inside = all((h) => {
      eg(h).raeume = []
      eg(h).oeffnungen = [{ id: 'innenfenster', wand: 'innen', art: 'fenster', abstand: 5, breite: 2, hoehe: 1 }]
    })
    expect(at(inside, 'tageslicht', 'innenfenster')).toEqual([])
    // Nor one that belongs to a room.
    expect(at(all(), 'tageslicht', 'fenster')).toEqual([])
    expect(list.find((a) => a.id === 'fenster')!.place).toBe('Fenster fenster')
  })

  it('measures how far the farthest corner is from a window', () => {
    // Window from x = 3.15 on, 2 m wide; the corner at 9.7, 3.9 is 4.55 m beside and 3.6 m behind it.
    const near = all(windowOnly(2, 2.4))
    expect(at(near, 'tageslicht', 'sued')[1]).toEqual(['wert', 'Die hinterste Ecke ist 5,80 m vom nächsten Fenster entfernt, dessen Oberkante liegt auf 2,40 m.'])
    const low = all(windowOnly(2, 2.3))
    expect(at(low, 'tageslicht', 'sued')[1]).toEqual(['hinweis', 'Die hinterste Ecke ist 5,80 m vom nächsten Fenster entfernt, dessen Oberkante liegt auf 2,30 m. Als Faustwert gilt höchstens das 2,5-Fache davon (5,75 m).'])
  })

  it('picks the corner by the height of its window, not by distance alone', () => {
    const list = all((h) => {
      eg(h).oeffnungen = [
        { id: 'niedrig', wand: 'eg-s', art: 'fenster', abstand: 1, breite: 1, hoehe: 0.5, bruestung: 0.5 },
        { id: 'hoch', wand: 'eg-s', art: 'fenster', abstand: 7, breite: 1.5, hoehe: 2.4 },
      ]
    })
    // The right corner is 3.75 m from the high window, which reaches 6 m.
    expect(at(list, 'tageslicht', 'sued')[1]).toEqual(['hinweis', 'Die hinterste Ecke ist 3,70 m vom nächsten Fenster entfernt, dessen Oberkante liegt auf 1,00 m. Als Faustwert gilt höchstens das 2,5-Fache davon (2,50 m).'])
  })

  it('counts the sill into the upper edge', () => {
    const list = all((h) => {
      windowOnly(2, 1.4)(h)
      opening(h, 'fenster').bruestung = 1
    })
    expect(at(list, 'tageslicht', 'sued')[1]![0]).toBe('wert')
  })

  it('leaves the distance open when only an outside door is close enough', () => {
    const list = all((h) => (opening(h, 'tuer').hoehe = 2.2))
    expect(at(list, 'tageslicht', 'sued')[1]).toEqual(['fehlt', 'Die hinterste Ecke ist 7,74 m vom nächsten Fenster entfernt, dessen Oberkante liegt auf 2,20 m. Als Faustwert gilt höchstens das 2,5-Fache davon (5,50 m). Eine Außentür ist näher. Ob sie verglast ist, steht nicht im Modell.'])
  })

  it('says nothing about a room without any floor', () => {
    const list = all((h) => eg(h).raeume!.push({ id: 'schacht', name: 'Schacht', umriss: [[3, 5.6], [4, 5.6], [4, 6.4], [3, 6.4]] }))
    expect(at(list, 'tageslicht', 'schacht')).toEqual([])
  })

  it('says nothing about rooms that are no living area', () => {
    expect(at(all((h) => (eg(h).raeume![1]!.wohnflaeche = 'keine')), 'tageslicht', 'nord')).toEqual([])
  })
})

describe('storage', () => {
  it('names shelves, or that there are none', () => {
    const none = 'Es ist kein Regal eingetragen. Wie viel Stauraum geplant ist, lässt sich deshalb nicht sagen.'
    expect(at(all(), 'stauraum', null)).toContainEqual(['fehlt', none])
    const list = all((h) => {
      const shelf = { art: 'regal' as const, name: 'Regal', breite: 1.2, tiefe: 0.4, hoehe: 2 }
      eg(h).moebel = [{ ...shelf, id: 'r1', ort: [1, 1] }, { ...shelf, id: 'r2', ort: [3, 1] }, { ...shelf, id: 't', ort: [5, 2], art: 'tisch' }]
    })
    expect(at(list, 'stauraum', 'eg')).toContainEqual(['wert', 'Regale: 2, zusammen 2,40 m breit, Stellfläche 0,96 m².'])
    expect(list.map((a) => a.text)).not.toContain(none)
  })

  it('says that the use of rooms is unknown', () => {
    expect(at(all(), 'stauraum', null)).toContainEqual(['fehlt', 'Welche Räume zum Abstellen gedacht sind, steht nicht im Modell.'])
  })

  it('measures the low floor under the roof', () => {
    // Knee wall 1 m, slope 30°: 2 m are reached 1.732 m from the outer face, 1.432 m from the inner one. 2 × 9.4 × 1.432 m².
    // The stairwell lies at y = 5.5 to 6.5 and takes 4 × 0.232 m² of it.
    const area = 2 * 9.4 * (Math.sqrt(3) - 0.3) - 4 * (6.5 - (8 - Math.sqrt(3)))
    expect(at(all(), 'stauraum', 'dg')).toEqual([['wert', `${area.toFixed(2).replace('.', ',')} m² Boden liegen unter weniger als 2 m lichter Höhe, etwa für niedrige Schränke.`]])
    expect(at(all((h) => (h.dach = null)), 'stauraum', 'dg')).toEqual([['fehlt', 'Oben: Ohne Dach ist die lichte Höhe unbekannt.']])
  })

  // A strip along the knee wall, in the room 3 or 7 cm long and 1.432 m deep: 0.04 and 0.10 m².
  it.each([[0.03, 0], [0.07, 1]])('forgives slips of the drawing (%f m)', (width, entries) => {
    const list = all((h) => (dg(h).raeume![0]!.umriss = [[0.3, 0.3], [0.3 + width, 0.3], [0.3 + width, 2], [9.7, 2], [9.7, 5], [0.3, 5]]))
    expect(at(list, 'stauraum', 'dg')).toHaveLength(entries)
  })

  it.each(['voll', 'keine'] as const)('leaves the low floor open for a room (%s) that the storey above does not cover', (wohnflaeche) => {
    const list = all((h) => {
      eg(h).raeume![1]!.wohnflaeche = wohnflaeche
      Object.assign(dg(h), { umriss: [[0, 0], [10, 0], [10, 4], [0, 4]], waende: [], raeume: [] })
    })
    expect(at(list, 'stauraum', 'eg')).toEqual([['fehlt', 'Nord: Das Geschoss darüber deckt den Raum nicht ganz ab, dort ist die lichte Höhe unbekannt.']])
  })

  it('leaves the low floor open without a roof, whether or not the room is living area', () => {
    const list = all((h) => {
      h.dach = null
      dg(h).raeume![0]!.wohnflaeche = 'keine'
    })
    expect(at(list, 'stauraum', 'dg')).toEqual([['fehlt', 'Oben: Ohne Dach ist die lichte Höhe unbekannt.']])
  })

  it('measures the floor under a stair, but not where another one comes up', () => {
    expect(at(all(), 'stauraum', 'treppe')).toEqual([['wert', 'Unter der Treppe liegen 4,00 m² Boden.']])
    const list = all((h) => {
      h.geschosse.unshift({ ...structuredClone(eg(h)), id: 'kg', name: 'Keller', hoehe_ok: -3, waende: [], oeffnungen: [], raeume: [], treppen: [{ id: 'kellertreppe', von: [2, 6], bis: [6, 6], breite: 1, steigungen: 16, nach: 'eg' }] })
    })
    expect(at(list, 'stauraum', 'treppe')).toEqual([])
    expect(at(list, 'stauraum', 'kellertreppe')).toHaveLength(1)
  })
})

describe('cost drivers', () => {
  it('adds up the openings to the outside', () => {
    expect(at(all(), 'kosten', null)).toContainEqual(['wert', 'Öffnungen nach draußen: 2 mit zusammen 5,40 m². Fenster in 1 Größe.'])
    const list = all((h) => dg(h).oeffnungen = [
      { id: 'a', wand: 'dg-s', art: 'fenster', abstand: 1, breite: 1.5, hoehe: 0.5 },
      { id: 'b', wand: 'dg-s', art: 'fenster', abstand: 4, breite: 1.5, hoehe: 0.5 },
    ])
    expect(at(list, 'kosten', null)).toContainEqual(['wert', 'Öffnungen nach draußen: 4 mit zusammen 6,90 m². Fenster in 2 Größen.'])
  })

  it.each([[2.5, 0], [2.51, 1]])('judges an opening of %f m', (breite, hints) => {
    expect(at(all((h) => Object.assign(opening(h, 'fenster'), { abstand: 6, breite })), 'kosten', 'fenster')).toHaveLength(hints)
  })

  it('compares the outline with a square', () => {
    // 36 m around 80 m²; a square has 35.78 m.
    expect(at(all(), 'kosten', 'eg')).toEqual([['wert', 'Umriss 36,00 m lang mit 4 Ecken, 0,6 % länger als ein Quadrat gleicher Fläche.']])
    const list = all(bareGround([[0, 0], [10, 0], [10, 2], [3, 2], [3, 8], [0, 8]]))
    // 36 m around 38 m²; a square has 24.66 m.
    expect(at(list, 'kosten', 'eg')).toEqual([['hinweis', 'Umriss 36,00 m lang mit 6 Ecken, 46,0 % länger als ein Quadrat gleicher Fläche. Als Faustwert gelten höchstens 15 %, denn mehr Außenwand und Ecken kosten mehr.']])
  })

  // A rectangle of 2.9 : 1 is 14.5 % longer than a square, one of 3 : 1 15.5 %.
  it.each([[2.9, 'wert'], [3, 'hinweis']])('judges a rectangle of %f : 1', (ratio, kind) => {
    expect(at(all(bareGround([[0, 0], [ratio * 4, 0], [ratio * 4, 4], [0, 4]])), 'kosten', 'eg')[0]![0]).toBe(kind)
  })

  // 0.04 and 0.06 m².
  it.each([[7.996, 0], [7.994, 1]])('forgives slips of the drawing (%f m)', (depth, hints) => {
    const list = all((h) => (eg(h).umriss = [[0, 0], [10, 0], [10, depth], [0, depth]]))
    expect(at(list, 'kosten', 'dg').filter(([, text]) => text!.includes('ragen über'))).toHaveLength(hints)
  })

  it('points out a storey that reaches out over the one below', () => {
    const list = all((h) => (eg(h).umriss = [[0, 0], [10, 0], [10, 7], [0, 7]]))
    expect(at(list, 'kosten', 'dg')).toContainEqual(['hinweis', '10,00 m² ragen über das Geschoss darunter hinaus.'])
    expect(at(all(), 'kosten', 'dg').map(([kind]) => kind)).not.toContain('hinweis')
  })

  describe('load-bearing walls', () => {
    const bearing = (above: string, below: string) => (h: Input) => {
      for (const w of [...eg(h).waende!, ...dg(h).waende!]) w.tragend = 'nein'
      eg(h).waende!.find((w) => w.id === 'innen')!.tragend = below as 'ja'
      dg(h).waende!.push({ id: 'oben-innen', von: [0.3, 4], bis: [9.7, 4], staerke: 0.3, tragend: above as 'ja' })
    }
    it('are fine one above the other, even if the upper one is thicker', () => {
      expect(at(all(bearing('ja', 'ja')), 'kosten', 'oben-innen')).toEqual([])
      expect(at(all(bearing('nein', 'nein')), 'kosten', 'oben-innen')).toEqual([])
    })
    it('are pointed out when nothing below bears them', () => {
      expect(at(all(bearing('ja', 'nein')), 'kosten', 'oben-innen')).toEqual([['hinweis', '9,40 m dieser tragenden Wand stehen nicht über einer tragenden Wand. Ob das eine Abfangung braucht, klärt der Statiker.']])
    })
    it('are measured in part', () => {
      const list = all((h) => {
        bearing('ja', 'ja')(h)
        eg(h).waende!.find((w) => w.id === 'innen')!.bis = [5, 4]
      })
      expect(at(list, 'kosten', 'oben-innen')[0]![1]).toContain('4,70 m dieser')
    })
    it.each([[9.41, 0], [9.39, 1]])('may end 0.3 m beside the lower one (%f)', (end, hints) => {
      const list = all((h) => {
        bearing('ja', 'ja')(h)
        eg(h).waende!.find((w) => w.id === 'innen')!.bis = [end, 4]
      })
      expect(at(list, 'kosten', 'oben-innen')).toHaveLength(hints)
    })
    it('stay open when it is unknown what bears', () => {
      expect(at(all(bearing('ja', 'unbekannt')), 'kosten', 'oben-innen')).toEqual([['fehlt', '9,40 m dieser tragenden Wand stehen über Wänden, bei denen tragend nicht angegeben ist.']])
      expect(at(all(bearing('unbekannt', 'ja')), 'kosten', 'dg')).toContainEqual(['fehlt', 'Bei 1 Wand ist nicht angegeben, ob sie tragend ist.'])
    })
  })

  describe('ground', () => {
    const ground = (change?: Parameters<typeof plot>[0], move?: (h: Input) => void) => at(advise(parsed(house(move)), createWorld(plot(change), parsed(house(move)))), 'kosten', null).at(-1)
    /** Rises along x by `rise` over the 10 m of the house. */
    const slope = (rise: number, move?: (h: Input) => void) =>
      ground((p) => (p.gelaende_hoehenpunkte = [[-20, -20, 100 - 2 * rise], [30, -20, 100 + 3 * rise], [30, 30, 100 + 3 * rise], [-20, 30, 100 - 2 * rise]]), move)
    it('is measured at the corners', () => {
      expect(ground()).toEqual(['wert', 'Das Gelände an den Hausecken unterscheidet sich um 0,00 m.'])
      expect(slope(0.99)).toEqual(['wert', 'Das Gelände an den Hausecken unterscheidet sich um 0,99 m.'])
      expect(slope(1)![0]).toBe('wert')
      expect(slope(1.01)![0]).toBe('hinweis')
      expect(slope(1.5)).toEqual(['hinweis', 'Das Gelände an den Hausecken unterscheidet sich um 1,50 m. Als Faustwert gilt höchstens 1 m, darüber werden Aushub, Abstützung und Sockel teurer.'])
    })
    it('is measured where the house really stands', () => {
      // Turned by 90°, the house is only 8 m long in the direction of the slope: 0.8 × 1.5 m.
      expect(slope(1.5, (h) => (h.lage = { bezugspunkt: [9, 3], drehung: 90, ok_eg_nn: 100 }))![1]).toContain('um 1,20 m')
      // Far enough to the side it leaves the measured ground.
      expect(ground(undefined, (h) => (h.lage.bezugspunkt = [25, 0]))![0]).toBe('fehlt')
    })
    it('is named when it is unknown', () => {
      expect(at(all(), 'kosten', null).at(-1)).toEqual(['fehlt', 'Ohne Grundstück ist das Gelände am Haus unbekannt.'])
      expect(ground((p) => (p.gelaende_hoehenpunkte = [[2, 2, 99], [5, 2, 99], [5, 5, 99]]))).toEqual(['fehlt', 'Eine Hausecke liegt außerhalb der Höhenpunkte des Geländes.'])
    })
  })
})

it('stays quick with very many rooms, openings and corners', () => {
  const outline = (x: number, y: number, size: number, n: number): [number, number][] => {
    const steps = Array.from({ length: n }, (_, i) => (i * size) / n)
    return [...steps.map((s): [number, number] => [x + s, y]), ...steps.map((s): [number, number] => [x + size, y + s]), ...steps.map((s): [number, number] => [x + size - s, y + size]), ...steps.map((s): [number, number] => [x, y + size - s])]
  }
  const big = parsed(house((h) => {
    bareGround(outline(0, 0, 200, 125))(h)
    h.dach = null
    dg(h).raeume = []
    eg(h).raeume = Array.from({ length: 200 }, (_, i) => ({ id: `r${i}`, name: `R${i}`, umriss: outline((i % 20) * 10 + 0.5, Math.floor(i / 20) * 10 + 0.5, 9, 50) }))
    eg(h).waende = Array.from({ length: 10 }, (_, i) => ({ id: `w${i}`, von: [0, i * 10 + 0.2], bis: [200, i * 10 + 0.2], staerke: 0.4 }))
    eg(h).oeffnungen = eg(h).waende!.flatMap((w) => Array.from({ length: 200 }, (_, i) => ({ id: `${w.id}-${i}`, wand: w.id!, art: 'fenster' as const, abstand: i + 0.1, breite: 0.5, hoehe: 1 })))
  }))
  const before = performance.now()
  expect(advise(big, null).length).toBeGreaterThan(400)
  // Without looking only at rooms near an opening this takes 15 s and more, now about one; the limit leaves room for a busy computer.
  expect(performance.now() - before).toBeLessThan(8_000)
})

describe('dormers, roof windows and landings', () => {
  // Rooms of the attic reach to the eaves; the dormer's front stands 1 m behind the outer face.
  const attic = (h: Input) => {
    Object.assign(h.dach!, { gauben: [{ id: 'gaube', seite: 'klein', abstand: 3, breite: 4, zurueck: 1, hoehe: 2.5, wandstaerke: 0.2 }] })
    dg(h).oeffnungen = [{ id: 'gaubenfenster', wand: 'gaube', art: 'fenster', abstand: 0.5, breite: 2, hoehe: 0.8, bruestung: 1.6 }]
  }
  const roofWindow = (more = {}) => (h: Input) => void Object.assign(h.dach!, { aufbauten: [{ id: 'df', art: 'dachfenster', seite: 'gross', abstand: 4, breite: 1, zurueck: 2, laenge: 1.5, ...more }] })

  it('keep dormers right with the ridge along y, and leave out a room that ends before the front', () => {
    const turned = (h: Input) => {
      attic(h)
      h.dach!.firstrichtung = 'y'
      ;(h.dach as any).gauben[0].abstand = 2
    }
    expect(at(all(turned), 'tageslicht', 'oben')[0]![1]).toContain('Fensterfläche 1,60 m²')
    const short = all((h) => {
      attic(h)
      dg(h).raeume![0]!.umriss = [[0.3, 1.5], [9.7, 1.5], [9.7, 7.7], [0.3, 7.7]]
    })
    expect(at(short, 'tageslicht', 'oben')).toEqual([['hinweis', 'Der Raum hat kein Fenster nach draußen.']])
    expect(at(short, 'tageslicht', 'gaubenfenster')).toEqual([['fehlt', expect.stringContaining('gehört zu keinem Raum')]])
  })

  it.each(['klein', 'gross'])('count a window in a dormer as window to the outside (%s)', (seite) => {
    const list = all((h) => {
      attic(h)
      Object.assign((h.dach as any).gauben[0], { seite })
    })
    const [share, corner] = at(list, 'tageslicht', 'oben')
    expect(share![1]).toContain('Fensterfläche 1,60 m²')
    // Inner face of the front 1.2 m behind the outer face; farthest corner at the other eaves.
    expect(corner![1]).toContain(`${Math.hypot(4.2, 6.5).toFixed(2).replace('.', ',')} m vom nächsten Fenster`)
    expect(at(list, 'tageslicht', 'gaubenfenster')).toEqual([])
  })

  it('lead outside through a door in a dormer', () => {
    const list = all((h) => {
      attic(h)
      Object.assign(dg(h).oeffnungen![0]!, { art: 'tuer', bruestung: 0, hoehe: 2 })
      ;(h.dach as any).gauben[0].bis_boden = true
    })
    expect(at(list, 'aufteilung', 'oben')[0]![1]).toContain('Türen und Durchgänge: 1 (nach draußen)')
  })

  it('count a roof window by its length along the slope, for light and costs', () => {
    const list = all(roofWindow({ abstand: 4.5 }))
    const [share, corner] = at(list, 'tageslicht', 'oben')
    expect(share![1]).toContain('Fensterfläche 1,50 m²')
    // Upper edge 2 + 1.5 · cos 30° = 3.30 m behind the eaves, 1 + 3.30 · tan 30° = 2.90 m high.
    expect(corner![1]).toContain('Oberkante liegt auf 2,90 m')
    // Upper edge at y = 8 - 3.30 from x 4.5 to 5.5; the corner at 9.7, 0.3 is 4.2 m beside and 4.40 m before it.
    expect(corner![1]).toContain('hinterste Ecke ist 6,08 m')
    // Door 1 × 2.1, window 1.5 × 2.2 and the roof window 1 × 1.5.
    expect(at(list, 'kosten', null)[0]![1]).toBe('Öffnungen nach draußen: 3 mit zusammen 6,90 m². Fenster in 2 Größen.')
  })

  it('give each room its part of a roof window, and name one without a room', () => {
    const half = (h: Input) => {
      roofWindow()(h)
      dg(h).raeume = [{ id: 'west', name: 'West', umriss: [[0.3, 0.3], [4.5, 0.3], [4.5, 7.7], [0.3, 7.7]] }, { id: 'ost', name: 'Ost', umriss: [[4.5, 0.3], [9.7, 0.3], [9.7, 7.7], [4.5, 7.7]] }]
    }
    expect(at(all(half), 'tageslicht', 'df')).toEqual([])
    for (const id of ['west', 'ost']) expect(at(all(half), 'tageslicht', id)[0]![1]).toContain('Fensterfläche 0,75 m²')
    const none = all((h) => {
      half(h)
      dg(h).raeume!.pop()
      ;(h.dach as any).aufbauten[0].abstand = 6
    })
    expect(at(none, 'tageslicht', 'df')).toEqual([['fehlt', expect.stringContaining('gehört zu keinem Raum')]])
    expect(at(none, 'tageslicht', 'west')).toEqual([['hinweis', 'Der Raum hat kein Fenster nach draußen.']])
  })

  it.each(['solar', 'schornstein'])('do not take a part for a window: %s', (art) => expect(all(roofWindow({ art }))).toEqual(all()))

  it.each([[4.05, 'West', true], [4.95, 'Ost', true], [4.005, 'West', false]])('give a room also a small part, but no slip of the drawing (wall at %s, %s)', (wall, name, counts) => {
    const list = all((h) => {
      roofWindow()(h)
      dg(h).raeume = [{ id: 'west', name: 'West', umriss: [[0.3, 0.3], [wall, 0.3], [wall, 7.7], [0.3, 7.7]] }, { id: 'ost', name: 'Ost', umriss: [[wall, 0.3], [9.7, 0.3], [9.7, 7.7], [wall, 7.7]] }]
    })
    const text = at(list, 'tageslicht', name.toLowerCase())[0]![1]
    if (counts) expect(text).toMatch(/Fensterfläche 0,0[78] m²/)
    else expect(text).toBe('Der Raum hat kein Fenster nach draußen.')
  })

  it('leave wide roof windows and garages out', () => {
    expect(all(roofWindow({ abstand: 3, breite: 3 })).filter((a) => a.id === 'df')).toEqual([])
    const garage = all((h) => (h.aussen = { nebengebaeude: [{ id: 'garage', name: 'Garage', umriss: [[3, -6], [9, -6], [9, 0], [3, 0]], hoehe_ok: 0, hoehe: 2.5 }] }))
    expect(garage).toEqual(all())
  })

  it('count a small roof window once', () => {
    const list = all((h) => {
      roofWindow({ breite: 0.2, laenge: 0.2 })(h)
    })
    expect(at(list, 'tageslicht', 'df')).toEqual([])
    expect(at(list, 'tageslicht', 'oben')[0]![1]).toContain('Fensterfläche 0,04 m²')
  })

  it('take the height of the roof itself for a window that ends at the front of a dormer', () => {
    const list = all((h) => {
      roofWindow({ seite: 'klein', zurueck: 0.5, laenge: 1.5 / Math.cos(Math.PI / 6) })(h)
      Object.assign(h.dach!, { gauben: [{ id: 'gaube', seite: 'klein', abstand: 3, breite: 4, zurueck: 2, hoehe: 2.9, wandstaerke: 0.2 }] })
    })
    // 1 + 2 · tan 30°
    expect(at(list, 'tageslicht', 'oben')[1]![1]).toContain('Oberkante liegt auf 2,15 m')
  })

  it('measure every flight of a stair with a landing once, and arrive at the end of the last', () => {
    const list = all((h) => {
      // Up to the east, turn, and back to the west one stair width further south.
      eg(h).treppen = [{ id: 'treppe', von: [2, 7], bis: [4.16, 7], breite: 1, steigungen: 8, nach: 'dg', podeste: [{ umriss: [[4.16, 5.5], [5.16, 5.5], [5.16, 7.5], [4.16, 7.5]], von: [4.16, 6], bis: [2, 6], steigungen: 8 }] }]
      dg(h).raeume = [{ id: 'west', name: 'West', umriss: [[0.3, 0.3], [2.1, 0.3], [2.1, 7.7], [0.3, 7.7]] }, { id: 'ost', name: 'Ost', umriss: [[2.1, 0.3], [9.7, 0.3], [9.7, 7.7], [2.1, 7.7]] }]
    })
    expect(at(list, 'aufteilung', 'treppe')).toEqual([['wert', 'Steigung 18,8 cm, Auftritt 27,0 cm, Breite 1,00 m. Schrittmaß 64,5 cm.']])
    // Two flights of 2.16 m and the landing of 1 × 2 m.
    expect(at(list, 'stauraum', 'treppe')).toEqual([['wert', 'Unter der Treppe liegen 6,32 m² Boden.']])
    expect(at(list, 'aufteilung', 'west')[0]![1]).toContain('Treppen: 1')
    expect(at(list, 'aufteilung', 'ost')[0]![1]).not.toContain('Treppen')
  })

  it('name two equal stairs both', () => {
    const list = all((h) => {
      h.aussen = { treppen: ['links', 'rechts'].map((id, i) => ({ id, von: [2 + 4 * i, -4], bis: [2 + 4 * i, -1], breite: 0.6, steigungen: 4, hoehe_von: -1.7, hoehe_bis: 0 })) }
    })
    expect(at(list, 'aufteilung', 'links').length).toBeGreaterThan(2)
    expect(at(list, 'aufteilung', 'rechts')).toEqual(at(list, 'aufteilung', 'links'))
  })
})
