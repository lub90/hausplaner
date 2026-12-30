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

  it('names a window that belongs to no room', () => {
    const list = all((h) => (eg(h).raeume = []))
    expect(at(list, 'tageslicht', 'fenster')).toEqual([['fehlt', 'Das Fenster gehört zu keinem Raum und zählt deshalb nirgends mit.']])
  })

  it('measures how far the farthest corner is from a window', () => {
    // Window from x = 3.15 on, 2 m wide; the corner at 9.7, 3.9 is 4.55 m beside and 3.6 m behind it.
    const near = all(windowOnly(2, 2.4))
    expect(at(near, 'tageslicht', 'sued')[1]).toEqual(['wert', 'Die hinterste Ecke ist 5,80 m vom nächsten Fenster entfernt, dessen Oberkante liegt auf 2,40 m.'])
    const low = all(windowOnly(2, 2.3))
    expect(at(low, 'tageslicht', 'sued')[1]).toEqual(['hinweis', 'Die hinterste Ecke ist 5,80 m vom nächsten Fenster entfernt, dessen Oberkante liegt auf 2,30 m. Als Faustwert gilt höchstens das 2,5-Fache davon (5,75 m).'])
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
    const list = all((h) => {
      eg(h).umriss = [[0, 0], [10, 0], [10, 2], [3, 2], [3, 8], [0, 8]]
      eg(h).raeume = []
      eg(h).waende = []
      eg(h).oeffnungen = []
    })
    // 36 m around 38 m²; a square has 24.66 m.
    expect(at(list, 'kosten', 'eg')).toEqual([['hinweis', 'Umriss 36,00 m lang mit 6 Ecken, 46,0 % länger als ein Quadrat gleicher Fläche. Als Faustwert gelten höchstens 15 %, denn mehr Außenwand und Ecken kosten mehr.']])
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
    it('stay open when it is unknown what bears', () => {
      expect(at(all(bearing('ja', 'unbekannt')), 'kosten', 'oben-innen')).toEqual([['fehlt', '9,40 m dieser tragenden Wand stehen über Wänden, bei denen tragend nicht angegeben ist.']])
      expect(at(all(bearing('unbekannt', 'ja')), 'kosten', 'dg')).toContainEqual(['fehlt', 'Bei 1 Wand ist nicht angegeben, ob sie tragend ist.'])
    })
  })

  describe('ground', () => {
    const ground = (change?: Parameters<typeof plot>[0]) => at(advise(parsed(house()), createWorld(plot(change), parsed(house()))), 'kosten', null).at(-1)
    /** Rises along x by `rise` over the 10 m of the house. */
    const slope = (rise: number) => ground((p) => (p.gelaende_hoehenpunkte = [[-20, -20, 100 - 2 * rise], [30, -20, 100 + 3 * rise], [30, 30, 100 + 3 * rise], [-20, 30, 100 - 2 * rise]]))
    it('is measured at the corners', () => {
      expect(ground()).toEqual(['wert', 'Das Gelände an den Hausecken unterscheidet sich um 0,00 m.'])
      expect(slope(0.99)).toEqual(['wert', 'Das Gelände an den Hausecken unterscheidet sich um 0,99 m.'])
      expect(slope(1.5)).toEqual(['hinweis', 'Das Gelände an den Hausecken unterscheidet sich um 1,50 m. Als Faustwert gilt höchstens 1 m, darüber werden Aushub, Abstützung und Sockel teurer.'])
    })
    it('is named when it is unknown', () => {
      expect(at(all(), 'kosten', null).at(-1)).toEqual(['fehlt', 'Ohne Grundstück ist das Gelände am Haus unbekannt.'])
      expect(ground((p) => (p.gelaende_hoehenpunkte = [[2, 2, 99], [5, 2, 99], [5, 5, 99]]))).toEqual(['fehlt', 'Eine Hausecke liegt außerhalb der Höhenpunkte des Geländes.'])
    })
  })
})

it('never claims that something is permitted or sound', () => {
  const list = [...all(), ...all((h) => (h.dach = null))]
  for (const { text } of list) expect(text).not.toMatch(/zulässig|erlaubt|genehmig|standsicher|eingehalten|verletzt/i)
  expect(new Set(list.map((a) => a.topic))).toEqual(new Set(['aufteilung', 'tageslicht', 'stauraum', 'kosten']))
})
