import { z } from 'zod'

// Keys are German because they are the project's file format (docs/projektformat.md).

// The limits catch slips such as map coordinates among local ones; without them one typo can freeze the view.
const place = z.number().min(-1000).max(1000)
const altitude = z.number().min(-500).max(9000)
const level = z.number().min(-100).max(100)
const size = z.number().positive().max(100)
const steps = z.int().min(2).max(100)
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
  umgebung: z.string().nullable().default(null),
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
        hoehe_m: size.nullable(),
        hoehe_geschaetzt: z.boolean().default(false),
      }),
    )
    .default([]),
  /** Places where the ground is not as surveyed: excavations, terraced ground, retaining walls. */
  gelaende_stufen: z
    .array(
      z.object({
        id,
        umriss: z.array(point3).min(3).max(50),
        /** Width of the slope around it; 0 is a vertical edge. */
        boeschung: z.number().min(0).max(50).default(0),
      }),
    )
    .max(20)
    .default([]),
})

const wall = z.strictObject({
  id,
  von: point2,
  bis: point2,
  staerke: size,
  tragend: z.enum(['ja', 'nein', 'unbekannt']).default('unbekannt'),
})

const opening = z.strictObject({
  id,
  wand: id,
  art: z.enum(['tuer', 'fenster', 'durchgang']),
  abstand: place.min(0),
  breite: size,
  hoehe: size,
  bruestung: level.min(0).default(0),
  /** Bars outside, as in front of a floor-length window. */
  gelaender: z.boolean().default(false),
  fluegel: z.int().min(1).max(10).default(1),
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
  breite: size,
  steigungen: steps,
  nach: id,
})

const storeyStair = stair.extend({
  /** Each landing with the flight that leads on from it. */
  podeste: z.array(z.strictObject({ umriss: polygon, von: point2, bis: point2, steigungen: z.int().min(1).max(100) })).max(10).default([]),
})

/** Flat-roofed dormer in the slope of a gable roof. */
const dormer = z.strictObject({
  id,
  /** Eaves at the small or the large coordinate. */
  seite: z.enum(['klein', 'gross']),
  abstand: place.min(0),
  breite: size,
  zurueck: z.number().min(0).max(50).default(0),
  hoehe: size,
  wandstaerke: z.number().min(0.05).max(1).default(0.2),
  bis_boden: z.boolean().default(false),
})

/** Lies on one slope of a gable roof. */
const rooftop = z.strictObject({
  id,
  art: z.enum(['solar', 'dachfenster', 'schornstein']),
  seite: z.enum(['klein', 'gross']),
  abstand: place.min(0),
  breite: size,
  /** Lower edge behind the outer face of the wall, measured level; negative on the overhang. */
  zurueck: z.number().min(-10).max(50),
  /** Along the slope; level for chimneys. */
  laenge: size,
  /** Of a chimney above the highest point of the roof around it. */
  hoehe: size.default(0.8),
})

const storey = z.strictObject({
  id,
  name: z.string(),
  hoehe_ok: level,
  deckenstaerke: size,
  umriss: polygon,
  waende: z.array(wall).default([]),
  oeffnungen: z.array(opening).default([]),
  raeume: z.array(room).default([]),
  treppen: z.array(storeyStair).default([]),
})

const overhang = z.number().min(0).max(10)

const roof = z.strictObject({
  id,
  form: z.enum(['satteldach', 'walmdach', 'flachdach']),
  geschoss: id,
  neigung: z.number().min(0).max(75),
  firstrichtung: z.enum(['x', 'y']).default('x'),
  kniestock: level.min(0),
  ueberstand: overhang,
  /** Only for gable roofs, for both ends or first the one at the small coordinate; without it the overhang is the same all around. */
  ueberstand_giebel: z.union([overhang.transform((o): [number, number] => [o, o]), z.tuple([overhang, overhang])]).optional(),
  dicke: size,
  deckung: z.string().optional(),
  gauben: z.array(dormer).max(20).default([]),
  aufbauten: z.array(rooftop).max(50).default([]),
})

const outbuilding = z.strictObject({
  id,
  name: z.string(),
  umriss: z.array(point2).min(3).max(50),
  hoehe_ok: level,
  hoehe: size,
  dachstaerke: size.default(0.2),
  waende: z.array(wall).default([]),
  oeffnungen: z.array(opening).default([]),
  stuetzen: z.array(z.strictObject({ id, ort: point2, breite: z.number().min(0.02).max(2).default(0.12) })).max(100).default([]),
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
        schichten: z.array(z.strictObject({ material: z.string(), dicke: size })).min(1),
      }),
    )
    .default([]),
  dach: roof.nullable().default(null),
  aussen: z
    .strictObject({
      terrassen: z
        .array(z.strictObject({ id, name: z.string(), umriss: polygon, hoehe_ok: level }))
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
      /** Garages, carports, sheds: one level with a flat roof. */
      nebengebaeude: z.array(outbuilding).max(20).default([]),
    })
    .default({ terrassen: [], treppen: [], nebengebaeude: [] }),
})

const colour = z.string().regex(/^#[0-9a-fA-F]{6}$/, 'Farbe als #rrggbb angeben')
const look = { textur: id.optional(), farbe: colour.optional() }
const image = { id, bild: z.string().min(1) }
const edge = z.int().min(1).max(500)
/** Notes are for people only and never reach the browser. */
const noted = <T extends z.ZodRawShape>(shape: T) =>
  z.strictObject({ ...shape, hinweis: z.string().optional().transform(() => undefined) })

export const surroundingsSchema = noted({
  format: z.literal(1),
  /** One image covers breite × hoehe metres. */
  texturen: z.array(noted({ ...image, breite: size, hoehe: size })).max(60).default([]),
  boden: noted(look).prefault({}),
  flaechen: z
    .array(noted({ id, umriss: z.array(point2).min(3).max(100), drehung: z.number().default(0), ...look }))
    .max(40)
    .default([]),
  zaeune: z
    .array(
      noted({
        id,
        verlauf: z.array(point2).min(2).max(100),
        hoehe: z.number().positive().max(20),
        staerke: z.number().min(0).max(5).default(0),
        ...look,
      }),
    )
    .max(100)
    .default([]),
  gebaeude: z
    .array(
      noted({
        /** Name of the neighbour in grundstueck.json. */
        name: z.string(),
        ...look,
        /** Edge 1 runs from the first to the second corner. */
        seiten: z.array(noted({ kante: edge, ...look })).max(100).default([]),
        dach: noted({
          form: z.enum(['satteldach', 'flachdach']),
          /** Height of the eaves, measured like hoehe_m. */
          traufe: size.optional(),
          first_kante: edge.default(1),
          ueberstand: z.number().min(0).max(3).default(0.4),
          ...look,
        }).optional(),
        /** File in the format of haus.json, drawn instead of the simple shape. */
        modell: z.string().min(1).optional(),
        /** Walls of the model below its ground floor. */
        sockel: noted(look).optional(),
        gauben: noted(look).optional(),
        rahmen: colour.optional(),
        tueren: colour.optional(),
      }),
    )
    .max(200)
    .default([]),
  /** Look of the vertical edges in the ground, by the id of the step in grundstueck.json. */
  stufen: z.array(noted({ id, ...look })).max(20).default([]),
  baeume: z
    .array(
      noted({
        id,
        ort: point2,
        hoehe: z.number().positive().max(60),
        breite: z.number().positive().max(40),
        art: z.enum(['laub', 'kahl', 'nadel', 'busch']),
        farbe: colour.optional(),
      }),
    )
    .max(300)
    .default([]),
  himmel: noted({
    oben: colour,
    unten: colour,
    bilder: z
      .array(
        noted({
          ...image,
          /** Compass direction of the middle: 0 north, 90 east. */
          richtung: z.number().min(-360).max(360),
          breite: z.number().positive().max(360),
          /** Line of the horizon as part of the image height, from the top. */
          horizont: z.number().min(0).max(1),
        }),
      )
      .max(12)
      .default([]),
  })
    .nullable()
    .default(null),
})

export type Project = z.infer<typeof projectSchema>
export type Plot = z.infer<typeof plotSchema>
export type Surroundings = z.infer<typeof surroundingsSchema>
export type House = z.infer<typeof houseSchema>
export type Storey = House['geschosse'][number]
export type Wall = Storey['waende'][number]
export type Opening = Storey['oeffnungen'][number]
export type Roof = NonNullable<House['dach']>
export type Outbuilding = House['aussen']['nebengebaeude'][number]
/** Anything with walls on one floor. */
export type Level = Storey | Outbuilding
