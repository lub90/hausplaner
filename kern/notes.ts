import { Document, isMap, parseDocument, visit, type ParsedNode } from 'yaml'
import { z } from 'zod'
import { place } from './schema.ts'
import { texts } from './texts.ts'
import type { Result } from './validate.ts'

// Open points and conversations: Markdown files with a YAML head. Keys are German (docs/projektformat.md).

export const STATUSES = ['offen', 'wartet', 'geklaert', 'verworfen'] as const
export const PRIORITIES = ['hoch', 'mittel', 'niedrig'] as const

const noteId = z.string().regex(/^[\p{L}\p{N}][\p{L}\p{N}_-]{0,59}$/u, texts.noteId)
const line = z.string().trim().min(1).max(500)
/** An empty value in YAML counts as not given. */
const orEmpty = (value: unknown) => (value === undefined || value === '' ? [] : value)
const list = <T extends z.ZodType>(item: T) => z.preprocess(orEmpty, z.array(item).max(100))
const oneOrMore = z.preprocess((v) => (typeof v === 'string' && v ? [v] : orEmpty(v)), z.array(z.string().min(1).max(500)).min(1).max(100))
const optional = <T extends z.ZodType>(type: T) => z.preprocess((v) => (v === undefined || v === '' ? null : v), type.nullable())

// The YAML reader gives all values as text; the page sends numbers.
const coordinate = z.union([z.number(), z.string().regex(/^[+-]?\d+(\.\d+)?$/).transform(Number)]).pipe(place)
const point2 = z.tuple([coordinate, coordinate])
/** A part of the house, a point in a storey (house coordinates), or a point on the plot. */
const location = z.union([
  z.strictObject({ bauteil: z.string().min(1) }),
  z.strictObject({ geschoss: z.string().min(1), punkt: point2 }),
  z.strictObject({ punkt: point2 }),
])

const pointHead = z.object({
  id: noteId,
  titel: z.string().min(1).max(500),
  status: z.enum(STATUSES),
  mit: oneOrMore,
  prioritaet: z.enum(PRIORITIES),
  regeln: list(line),
  varianten: list(line),
  ort: optional(location),
  angelegt: z.iso.date(),
})
export const pointSchema = pointHead.extend({ text: z.string().max(5_000_000) })

const talkHead = z.object({
  datum: z.iso.date(),
  mit: oneOrMore,
  teilnehmer: list(line),
  variante: optional(line),
  stand: optional(line),
  punkte: list(noteId),
})

export type Location = z.infer<typeof location>
export type Point = z.infer<typeof pointSchema>
export type Talk = z.infer<typeof talkHead> & { text: string }

/** Splits head and text; null without a complete head. Line ends are \n here. */
function split(file: string): { head: string; text: string } | null {
  const lines = file.split('\n')
  const isFence = (l: string | undefined) => l !== undefined && /^---[ \t]*$/.test(l)
  const end = lines.findIndex((l, i) => i > 0 && isFence(l))
  if (!isFence(lines[0]) || end < 0) return null
  return { head: lines.slice(1, end).join('\n'), text: lines.slice(end + 1).join('\n') }
}

const unify = (file: string) => file.replace(/^\uFEFF/, '').replaceAll('\r\n', '\n')

/** All values stay text, so that 001, dates or "ja" are what they look like. */
const YAML = { schema: 'failsafe', prettyErrors: true, logLevel: 'silent' } as const

function readHead(head: string): Result<Document.Parsed<ParsedNode>> {
  const document = parseDocument(head, YAML)
  // Only the place: the reader's own message quotes the file's content.
  const problem = document.errors[0] ?? document.warnings[0]
  if (problem) return { ok: false, errors: [texts.headAt((problem.linePos?.[0].line ?? 0) + 1)] }
  let aliases = false
  visit(document, { Alias: () => ((aliases = true), visit.BREAK) })
  if (aliases) return { ok: false, errors: [texts.headAlias] }
  if (!isMap(document.contents)) return { ok: false, errors: [texts.noHead] }
  return { ok: true, value: document }
}

function parse<T>(file: string, schema: z.ZodType<T>): Result<T & { text: string }> {
  if (file.trim() === '') return { ok: false, errors: [texts.emptyFile] }
  const parts = split(unify(file))
  if (!parts) return { ok: false, errors: [texts.noHead] }
  const head = readHead(parts.head)
  if (!head.ok) return head
  const result = schema.safeParse(head.value.toJS())
  if (!result.success) return { ok: false, errors: result.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`) }
  return { ok: true, value: { ...result.data, text: parts.text } }
}

export const parsePoint = (file: string): Result<Point> => parse(file, pointHead)
export const parseTalk = (file: string): Result<Talk> => parse(file, talkHead)

/** Value as it stands in the file, or undefined when the field is left out. */
function written(value: unknown): unknown {
  if (value === null || (Array.isArray(value) && !value.length)) return undefined
  if (Array.isArray(value)) return value.map(written)
  if (typeof value === 'object') return Object.fromEntries(Object.entries(value!).map(([k, v]) => [k, written(v)]))
  return String(value)
}

/** The file with the point's values. Comments, unknown fields and everything unchanged stay as they are. */
export function editPoint(file: string | null, point: Point): string {
  const windows = file?.includes('\r\n') ?? false
  const parts = file === null ? null : split(unify(file))
  const before = file === null ? null : parsePoint(file)
  if (file !== null && (!parts || !before?.ok)) throw new Error(texts.noHead)
  const document: Document = parts ? parseDocument(parts.head, YAML) : new Document({}, YAML)
  let changed = false
  for (const key of Object.keys(pointHead.shape) as (keyof typeof pointHead.shape)[]) {
    if (before?.ok && JSON.stringify(before.value[key]) === JSON.stringify(point[key])) continue
    const single = key === 'mit' && point.mit.length === 1
    const value = written(single ? point.mit[0] : point[key])
    if (value === undefined) {
      if (document.has(key)) document.delete(key)
      else continue
    } else {
      document.set(key, document.createNode(value, { flow: true }))
    }
    changed = true
  }
  const head = changed || !parts ? document.toString({ lineWidth: 0, flowCollectionPadding: false }).trimEnd() : parts.head
  const result = `---\n${head}\n---\n${point.text.replaceAll('\r\n', '\n')}`
  return windows ? result.replaceAll('\n', '\r\n') : result
}

export interface PointFilter {
  mit?: string
  status?: readonly string[]
  prioritaet?: string
}

const isWith = (point: Point, contact: string) => point.mit.some((m) => m.toLowerCase() === contact.toLowerCase())

export const filterPoints = <T extends Point>(points: T[], { mit, status, prioritaet }: PointFilter): T[] =>
  points.filter((p) => (!mit || isWith(p, mit)) && (!status || status.includes(p.status)) && (!prioritaet || p.prioritaet === prioritaet))

export const byId = (a: { id: string }, b: { id: string }) => a.id.localeCompare(b.id, 'de', { numeric: true })

/** What is still to be discussed with one contact, urgent points first. */
export const agenda = <T extends Point>(points: T[], contact: string): T[] =>
  filterPoints(points, { mit: contact, status: ['offen', 'wartet'] }).toSorted(
    (a, b) => PRIORITIES.indexOf(a.prioritaet) - PRIORITIES.indexOf(b.prioritaet) || byId(a, b),
  )

/** Links that lead nowhere; often a typo, but never an error. */
export function noteHints(points: Point[], talks: (Talk & { file: string })[], variants: string[]): string[] {
  const known = new Set(points.map((p) => p.id))
  return [
    ...points.flatMap((p) => p.varianten.filter((v) => !variants.includes(v)).map((v) => texts.pointVariant(p.id, v))),
    ...talks.flatMap((t) => [
      ...(t.variante !== null && !variants.includes(t.variante) ? [texts.talkVariant(t.file, t.variante)] : []),
      ...t.punkte.filter((id) => !known.has(id)).map((id) => texts.talkPoint(t.file, id)),
    ]),
  ]
}
