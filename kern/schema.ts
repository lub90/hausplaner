import { z } from 'zod'

// Keys are German because they are the project's file format (docs/projektformat.md).

const number = z.number()
const positive = z.number().positive()
const point2 = z.tuple([number, number])
const point3 = z.tuple([number, number, number])
const polygon = z.array(point2).min(3)
const id = z.string().min(1)

export const projectSchema = z.object({
  format: z.literal(1),
  name: z.string(),
  // Missing counts as confidential.
  vertraulich: z.boolean().default(true),
  grundstueck: z.string(),
  varianten: z.string().default('varianten'),
  aktive_variante: z.string().nullable().default(null),
})

// Unknown fields (sources, notes, parcel numbers) are allowed in project and plot, but dropped here, so
// they never reach the browser.
export const plotSchema = z.object({
  grundstueck: z.object({ grenze: polygon }),
  gelaende_hoehenpunkte: z.array(point3).min(3),
  nachbargebaeude: z
    .array(
      z.object({
        name: z.string(),
        grundriss: polygon,
        // Height above the highest terrain point at the building's corners.
        hoehe_m: positive.nullable(),
        hoehe_geschaetzt: z.boolean().default(false),
      }),
    )
    .default([]),
})

const wall = z.strictObject({
  id,
  von: point2,
  bis: point2,
  staerke: positive,
  tragend: z.enum(['ja', 'nein', 'unbekannt']).default('unbekannt'),
})

const opening = z.strictObject({
  id,
  wand: id,
  art: z.enum(['tuer', 'fenster', 'durchgang']),
  abstand: number.min(0),
  breite: positive,
  hoehe: positive,
  bruestung: number.min(0).default(0),
})

const room = z.strictObject({
  id,
  name: z.string(),
  umriss: polygon,
  bodenaufbau: id.optional(),
})

const stair = z.strictObject({
  id,
  von: point2,
  bis: point2,
  breite: positive,
  steigungen: z.int().min(2),
  nach: id,
})

const storey = z.strictObject({
  id,
  name: z.string(),
  hoehe_ok: number,
  deckenstaerke: positive,
  umriss: polygon,
  waende: z.array(wall).default([]),
  oeffnungen: z.array(opening).default([]),
  raeume: z.array(room).default([]),
  treppen: z.array(stair).default([]),
})

const roof = z.strictObject({
  id,
  form: z.enum(['satteldach', 'walmdach', 'flachdach']),
  geschoss: id,
  neigung: number.min(0).max(75),
  firstrichtung: z.enum(['x', 'y']).default('x'),
  kniestock: number.min(0),
  ueberstand: number.min(0),
  dicke: positive,
  deckung: z.string().optional(),
})

export const houseSchema = z.strictObject({
  format: z.literal(1),
  name: z.string(),
  beispiel: z.boolean().default(false),
  lage: z.strictObject({ bezugspunkt: point2, drehung: number, ok_eg_nn: number }),
  geschosse: z.array(storey).min(1),
  bodenaufbauten: z
    .array(
      z.strictObject({
        id,
        name: z.string(),
        schichten: z.array(z.strictObject({ material: z.string(), dicke: positive })).min(1),
      }),
    )
    .default([]),
  dach: roof.nullable().default(null),
  aussen: z
    .strictObject({
      terrassen: z
        .array(z.strictObject({ id, name: z.string(), umriss: polygon, hoehe_ok: number }))
        .default([]),
      treppen: z
        .array(
          z.strictObject({
            id,
            von: point2,
            bis: point2,
            breite: positive,
            steigungen: z.int().min(2),
            hoehe_von: number,
            hoehe_bis: number,
          }),
        )
        .default([]),
    })
    .default({ terrassen: [], treppen: [] }),
})

export type Project = z.infer<typeof projectSchema>
export type Plot = z.infer<typeof plotSchema>
export type House = z.infer<typeof houseSchema>
export type Storey = House['geschosse'][number]
export type Wall = Storey['waende'][number]
export type Opening = Storey['oeffnungen'][number]
export type Roof = NonNullable<House['dach']>
