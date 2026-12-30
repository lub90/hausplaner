import { Document, isMap, isNode, isScalar, parseDocument, visit, type ParsedNode } from 'yaml'
import { z } from 'zod'
import { place, type House } from './schema.ts'
import { texts } from './texts.ts'
import type { Result } from './validate.ts'
import { hasPlace } from './visit.ts'

// Open points and conversations: Markdown files with a YAML head. Keys are German (docs/projektformat.md).

export const STATUSES = ['offen', 'wartet', 'geklaert', 'verworfen'] as const
export const PRIORITIES = ['hoch', 'mittel', 'niedrig'] as const

/** Size of a file, and of its head. The YAML reader gets slow with very many keys. */
export const MAX_NOTE = 256 * 1024
const MAX_HEAD = 64 * 1024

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
/** A part of the house, a point in a storey (house coordinates), or a point on the plot. `stelle` is measured from the part
 *  (kern/pins.ts), `hoehe` from the floor or the ground. */
const location = z.union([
  z.strictObject({ bauteil: z.string().min(1).max(500), stelle: z.tuple([coordinate, coordinate, coordinate]).optional() }),
  z.strictObject({ geschoss: z.string().min(1).max(500), punkt: point2, hoehe: coordinate.optional() }),
  z.strictObject({ punkt: point2, hoehe: coordinate.optional() }),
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
export const pointSchema = pointHead.extend({ text: z.string().max(MAX_NOTE) })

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
const YAML = { schema: 'failsafe', resolveKnownTags: false, prettyErrors: true, logLevel: 'silent' } as const

function readHead(head: string): Result<Document.Parsed<ParsedNode>> {
  if (head.length > MAX_HEAD) return { ok: false, errors: [texts.headTooLong] }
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

type Key = keyof typeof pointHead.shape
const KEYS = Object.keys(pointHead.shape) as Key[]
const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b)

/** One field as a line without its line end; '' when it is left out. */
function headLine(key: Key, point: Point): string {
  const value = written(key === 'mit' && point.mit.length === 1 ? point.mit[0] : point[key])
  if (value === undefined) return ''
  const document = new Document({}, YAML)
  document.set(key, document.createNode(value, { flow: true }))
  return document.toString({ lineWidth: 0, blockQuote: false, flowCollectionPadding: false }).trimEnd()
}

/** Replaces the changed fields in the text itself, so that every other character stays. */
function editHead(head: string, old: Point, point: Point): string {
  const contents = parseDocument(head, YAML).contents
  const pairs = isMap(contents) ? contents.items : []
  const added: string[] = []
  const cuts: { from: number; to: number; text: string }[] = []
  for (const key of KEYS) {
    if (same(old[key], point[key])) continue
    const text = headLine(key, point)
    const pair = pairs.find((p) => isScalar(p.key) && p.key.value === key)
    if (!isScalar(pair?.key) || !pair.key.range) {
      if (text) added.push(text)
      continue
    }
    const from = pair.key.range[0]
    const [start, valueEnd] = isNode(pair.value) && pair.value.range ? pair.value.range : [pair.key.range[1] + 1, pair.key.range[1] + 1]
    // A folded text ends with its line end, which stays.
    const to = head[valueEnd - 1] === '\n' ? valueEnd - 1 : valueEnd
    const comment = /#.*/.exec(head.slice(pair.key.range[1], start))?.[0]
    const lineEnd = head.indexOf('\n', to)
    const rest = head.slice(to, lineEnd < 0 ? head.length : lineEnd)
    if (text || comment || rest.trim()) cuts.push({ from, to, text: (text || `${key}:`) + (comment ? ` ${comment}` : '') + (rest.startsWith('#') ? ' ' : '') })
    else cuts.push({ from, to: lineEnd < 0 ? head.length : lineEnd + 1, text: '' })
  }
  let result = head
  for (const { from, to, text } of cuts.sort((a, b) => b.from - a.from)) result = result.slice(0, from) + text + result.slice(to)
  return [result.replace(/\n$/, ''), ...added].join('\n')
}

/** The same through the YAML writer: for unusual heads. It may change how other lines are laid out. */
function rewriteHead(head: string, old: Point, point: Point): string {
  const document = parseDocument(head, YAML)
  for (const key of KEYS) {
    if (same(old[key], point[key])) continue
    const value = written(point[key])
    if (value === undefined) document.delete(key)
    else document.set(key, document.createNode(value, { flow: true }))
  }
  return document.toString({ lineWidth: 0, flowCollectionPadding: false }).trimEnd()
}

/** The file with the point's values. Everything unchanged stays as it is, also comments and unknown fields. */
export function editPoint(file: string | null, point: Point): string {
  const text = point.text.replaceAll('\r\n', '\n')
  const whole = (head: string) => `---\n${head}\n---\n${text}`
  /** What was written must read back as it was meant, or nothing is written. */
  const reads = (content: string) => {
    const back = parsePoint(content)
    return back.ok && back.value.text === text && KEYS.every((key) => same(back.value[key], point[key]))
  }
  if (file === null) {
    const created = whole(KEYS.map((key) => headLine(key, point)).filter(Boolean).join('\n'))
    if (!reads(created)) throw new Error(texts.notReadable)
    return created
  }
  const parts = split(unify(file))
  const before = parsePoint(file)
  if (!parts || !before.ok) throw new Error(texts.noHead)
  let result = whole(editHead(parts.head, before.value, point))
  if (!reads(result)) result = whole(rewriteHead(parts.head, before.value, point))
  if (!reads(result)) throw new Error(texts.notReadable)
  if (file.includes('\r\n')) result = result.replaceAll('\n', '\r\n')
  return file.startsWith('\uFEFF') ? `\uFEFF${result}` : result
}

const LONGEST_TITLE = 80

/** Title and text of a quickly written note: its first line, and the rest. Null when nothing was written. */
export function splitNote(note: string): { titel: string; text: string } | null {
  const [, first, rest] = /^\s*(\S[^\n]*)([^]*)$/.exec(note.replaceAll('\r\n', '\n')) ?? []
  if (!first) return null
  const titel = first.replace(/\s+/g, ' ').trim()
  if (titel.length <= LONGEST_TITLE) return { titel, text: rest!.trim() }
  // Cut between two words if there are any; the whole line is kept in the text.
  const start = titel.slice(0, LONGEST_TITLE + 1).replace(/\s\S*$/, '').slice(0, LONGEST_TITLE).replace(/[\uD800-\uDBFF]$/, '')
  return { titel: `${start} …`, text: note.replaceAll('\r\n', '\n').trim() }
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
export function noteHints(points: Point[], talks: (Talk & { file: string })[], variants: { id: string; house: House | null }[]): string[] {
  const known = new Set(points.map((p) => p.id))
  const names = new Set(variants.map((v) => v.id))
  const misplaced = ({ id, ort, varianten }: Point): string[] => {
    if (!ort) return []
    const linked = variants.filter((v) => varianten.includes(v.id))
    const houses = (linked.length ? linked : variants).flatMap((v) => v.house ?? [])
    if (!houses.length || houses.some((house) => hasPlace(house, ort))) return []
    return [texts.pointPlace(id, 'bauteil' in ort ? ort.bauteil : 'geschoss' in ort ? ort.geschoss : '')]
  }
  return [
    ...points.flatMap((p) => [...p.varianten.filter((v) => !names.has(v)).map((v) => texts.pointVariant(p.id, v)), ...misplaced(p)]),
    ...talks.flatMap((t) => [
      ...(t.variante !== null && !names.has(t.variante) ? [texts.talkVariant(t.file, t.variante)] : []),
      ...t.punkte.filter((id) => !known.has(id)).map((id) => texts.talkPoint(t.file, id)),
    ]),
  ]
}
