import type { z } from 'zod'
import type { houseSchema, plotSchema } from './schema.ts'

/** Invented 10 × 8 m house with a stair to an attic; a fresh copy on every call. */
export function testHouse(): z.input<typeof houseSchema> & Record<string, any> {
  const umriss: [number, number][] = [[0, 0], [10, 0], [10, 8], [0, 8]]
  const outer = (p: string) => [
    { id: `${p}-s`, von: [0.15, 0.15] as [number, number], bis: [9.85, 0.15] as [number, number], staerke: 0.3 },
    { id: `${p}-o`, von: [9.85, 0.15] as [number, number], bis: [9.85, 7.85] as [number, number], staerke: 0.3 },
    { id: `${p}-n`, von: [9.85, 7.85] as [number, number], bis: [0.15, 7.85] as [number, number], staerke: 0.3 },
    { id: `${p}-w`, von: [0.15, 7.85] as [number, number], bis: [0.15, 0.15] as [number, number], staerke: 0.3 },
  ]
  return {
    format: 1,
    name: 'Testhaus',
    lage: { bezugspunkt: [0, 0], drehung: 0, ok_eg_nn: 100 },
    geschosse: [
      {
        id: 'eg', name: 'Erdgeschoss', hoehe_ok: 0, deckenstaerke: 0.4, umriss,
        waende: outer('eg'),
        oeffnungen: [
          { id: 'tuer', wand: 'eg-s', art: 'tuer', abstand: 4, breite: 1, hoehe: 2.1 },
          { id: 'fenster', wand: 'eg-s', art: 'fenster', abstand: 7, breite: 1.5, hoehe: 2.2 },
        ],
        treppen: [{ id: 'treppe', von: [2, 6], bis: [6, 6], breite: 1, steigungen: 16, nach: 'dg' }],
      },
      { id: 'dg', name: 'Dachgeschoss', hoehe_ok: 3, deckenstaerke: 0.3, umriss, waende: outer('dg') },
    ],
    dach: { id: 'dach', form: 'satteldach', geschoss: 'dg', neigung: 30, firstrichtung: 'x', kniestock: 1, ueberstand: 0.5, dicke: 0.3 },
  }
}

/** Flat plot at 99.7 m, so the ground floor is one step up. */
export function testPlot(): z.input<typeof plotSchema> & Record<string, any> {
  return {
    grundstueck: { grenze: [[-20, -20], [30, -20], [30, 30], [-20, 30]] },
    gelaende_hoehenpunkte: [[-20, -20, 99.7], [30, -20, 99.7], [30, 30, 99.7], [-20, 30, 99.7]],
    nachbargebaeude: [{ name: 'Nachbar', grundriss: [[20, 0], [25, 0], [25, 5], [20, 5]], hoehe_m: null }],
  }
}
