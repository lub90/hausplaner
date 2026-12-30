import { z } from 'zod'
import { texts } from './texts.ts'

// Keys are German because they are the project's file format (docs/projektformat.md).

// The limits catch slips such as map coordinates among local ones; without them one typo can freeze the view.
export const place = z.number().min(-1000).max(1000)
const altitude = z.number().min(-500).max(9000)
const level = z.number().min(-100).max(100)
const size = z.number().positive().max(100)
const steps = z.int().min(2).max(100)
function isTimeZone(name: string): boolean {
  try {
    return Boolean(new Intl.DateTimeFormat('en', { timeZone: name }))
  } catch {
    return false
  }
}
const point2 = z.tuple([place, place])
const point3 = z.tuple([place, place, altitude])
const polygon = z.array(point2).min(3).max(500)
const id = z.string().min(1)

export const projectSchema = z.object({
  format: z.literal(1),
  name: z.string(),
  // Missing counts as confidential.
  vertraulich: z.boolean().default(true),
  grundstueck: z.string(),
  varianten: z.string().default('varianten'),
  aktive_variante: z.string().nullable().default(null),
  /** Share of terraces that counts as living area; the ordinance allows at most one half. */
  terrassen_anteil: z.number().min(0).max(0.5).default(0.25),
  /** For the position of the sun; missing means that it is unknown. */
  standort: z
    .strictObject({
      breite: z.number().min(-90).max(90),
      laenge: z.number().min(-180).max(180),
      zeitzone: z.string().max(50).refine(isTimeZone, texts.timeZone).default('Europe/Berlin'),
    })
    .nullable()
    .default(null),
  /** Building rules of a German state that come with the program (regelsaetze/). */
  regelsatz: z.strictObject({ land: z.string().min(1).max(50), gebiet: z.string().max(50).default('allgemein') }).nullable().default(null),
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
        hoehe_m: size.nullable(),
        hoehe_geschaetzt: z.boolean().default(false),
      }),
    )
    .default([]),
})

const wall = z.strictObject({
  id,
  von: point2,
  bis: point2,
  staerke: size,
  tragend: z.enum(['ja', 'nein', 'unbekannt']).default('unbekannt'),
  /** Both sides; the other two win, seen from `von` to `bis`. */
  material: id.optional(),
  material_links: id.optional(),
  material_rechts: id.optional(),
})

const opening = z.strictObject({
  id,
  wand: id,
  art: z.enum(['tuer', 'fenster', 'durchgang']),
  abstand: place.min(0),
  breite: size,
  hoehe: size,
  bruestung: level.min(0).default(0),
})

const room = z.strictObject({
  id,
  name: z.string(),
  umriss: polygon,
  bodenaufbau: id.optional(),
  /** Material of the floor, instead of that of the storey. */
  boden: id.optional(),
  /** How the room counts as living area: fully, half (conservatory that cannot be heated) or not (cellar, heating, garage). */
  wohnflaeche: z.enum(['voll', 'halb', 'keine']).default('voll'),
})

const stair = z.strictObject({
  id,
  von: point2,
  bis: point2,
  breite: size,
  steigungen: steps,
  nach: id,
})

export const FURNITURE = ['block', 'tisch', 'stuhl', 'sofa', 'bett', 'regal'] as const

const furniture = z.strictObject({
  id,
  name: z.string(),
  art: z.enum(FURNITURE),
  /** Middle of the rectangle. */
  ort: point2,
  breite: size,
  tiefe: size,
  hoehe: size,
  /** Counterclockwise; at 0 the back faces +y. */
  drehung: z.number().min(-360).max(360).default(0),
  unterkante: level.min(0).default(0),
  material: id.optional(),
})

export const PATTERNS = ['glatt', 'dielen', 'fliesen', 'ziegel'] as const

const material = z.strictObject({
  id,
  name: z.string(),
  farbe: z.string().regex(/^#[0-9a-f]{6}$/i, texts.colour),
  muster: z.enum(PATTERNS).default('glatt'),
  /** Length and width of one board, tile or brick. */
  masse: z.tuple([z.number().min(0.01).max(10), z.number().min(0.01).max(10)]).optional(),
})

const storey = z.strictObject({
  id,
  name: z.string(),
  hoehe_ok: level,
  deckenstaerke: size,
  /** Whether it counts as a full storey under building law; left out: unknown. */
  vollgeschoss: z.boolean().optional(),
  umriss: polygon,
  /** Material of the floor. */
  boden: id.optional(),
  waende: z.array(wall).default([]),
  oeffnungen: z.array(opening).default([]),
  raeume: z.array(room).default([]),
  treppen: z.array(stair).default([]),
  moebel: z.array(furniture).max(500).default([]),
})

export const ROOF_FORMS = ['satteldach', 'walmdach', 'flachdach'] as const

const roof = z.strictObject({
  id,
  form: z.enum(ROOF_FORMS),
  geschoss: id,
  neigung: z.number().min(0).max(75),
  firstrichtung: z.enum(['x', 'y']).default('x'),
  kniestock: level.min(0),
  ueberstand: z.number().min(0).max(10),
  dicke: size,
  deckung: z.string().optional(),
  /** Only for the picture; rules read `deckung`. */
  material: id.optional(),
})

export const houseSchema = z.strictObject({
  format: z.literal(1),
  name: z.string(),
  beispiel: z.boolean().default(false),
  lage: z.strictObject({ bezugspunkt: point2, drehung: z.number().min(-360).max(360), ok_eg_nn: altitude }),
  geschosse: z.array(storey).min(1),
  bodenaufbauten: z
    .array(
      z.strictObject({
        id,
        name: z.string(),
        /** From top to bottom. `rohbau`: part of the shell, such as the slab. */
        schichten: z.array(z.strictObject({ material: z.string(), dicke: size, rohbau: z.boolean().default(false) })).min(1).max(50),
      }),
    )
    .default([]),
  materialien: z.array(material).max(200).default([]),
  dach: roof.nullable().default(null),
  aussen: z
    .strictObject({
      terrassen: z
        .array(z.strictObject({ id, name: z.string(), umriss: polygon, hoehe_ok: level, wohnflaeche: z.boolean().default(true) }))
        .default([]),
      treppen: z
        .array(
          z.strictObject({
            id,
            von: point2,
            bis: point2,
            breite: size,
            steigungen: steps,
            hoehe_von: level,
            hoehe_bis: level,
          }),
        )
        .default([]),
    })
    .default({ terrassen: [], treppen: [] }),
})

export type Project = z.infer<typeof projectSchema>
export type Place = NonNullable<Project['standort']>
export type Plot = z.infer<typeof plotSchema>
export type House = z.infer<typeof houseSchema>
export type Storey = House['geschosse'][number]
export type Wall = Storey['waende'][number]
export type Opening = Storey['oeffnungen'][number]
export type Stair = Storey['treppen'][number]
export type Terrace = House['aussen']['terrassen'][number]
export type Roof = NonNullable<House['dach']>
export type Furniture = Storey['moebel'][number]
export type Material = House['materialien'][number]
