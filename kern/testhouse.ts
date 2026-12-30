import type { z } from 'zod'
import type { Vec2 } from './plane.ts'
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

/** Three walls of different thickness that meet at 5, 3 in directions 50° apart, and their common outline, counterclockwise. */
export const threeWalls = (() => {
  const node: Vec2 = [5, 3]
  const arms = [[0, 0.4], [50, 0.2], [100, 0.2]].map(([turn, staerke]) => {
    const d: Vec2 = [Math.cos((turn! * Math.PI) / 180), Math.sin((turn! * Math.PI) / 180)]
    /** Point 2 m along the axis or at the node, on the left (1) or right (-1) face. */
    const face = (along: number, side: number): Vec2 => [node[0] + d[0] * along - d[1] * side * (staerke! / 2), node[1] + d[1] * along + d[0] * side * (staerke! / 2)]
    return { d, staerke: staerke!, face }
  })
  const outline = arms.flatMap((arm, i): Vec2[] => {
    const next = arms[(i + 1) % 3]!
    // Left face of this wall and right face of the next one: p + s · d = q + t · e.
    const [p, q] = [arm.face(0, 1), next.face(0, -1)]
    const s = ((q[0] - p[0]) * next.d[1] - (q[1] - p[1]) * next.d[0]) / (arm.d[0] * next.d[1] - arm.d[1] * next.d[0])
    return [arm.face(2, -1), arm.face(2, 1), [p[0] + s * arm.d[0], p[1] + s * arm.d[1]]]
  })
  const walls = arms.map(({ d, staerke }, i) => ({ id: `arm${i}`, von: node, bis: [node[0] + 2 * d[0], node[1] + 2 * d[1]] as Vec2, staerke }))
  return { walls, outline }
})()
