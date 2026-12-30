import { z } from 'zod'
import { areaInside, areaOutside } from './area.ts'
import { formatMeasure, measure, MEASURES, outlines, type MeasureName, type Part } from './measures.ts'
import type { Point } from './notes.ts'
import { along, contains, corners, crossesItself, distance, distanceToOutline, distanceToSegment, edges, signedArea, type Vec2 } from './plane.ts'
import { place, ROOF_FORMS } from './schema.ts'
import { format, texts } from './texts.ts'
import { duplicates, parse, type Result } from './validate.ts'
import type { World } from './walk.ts'

// Rules of a project or a state (docs/projektformat.md). They only name values and limits; the formulas are in measures.ts.

/** Differences below this come from rounding. */
const EPS = 1e-6

const names = Object.keys(MEASURES) as MeasureName[]
const anyMeasure = z.enum(names)
const numberMeasure = z.enum(names.filter((name) => !MEASURES[name].text))
const number = z.number().min(-1e6).max(1e6)
const share = z.number().min(0).max(10)
const line = z.string().trim().min(1).max(500)
const ref = z.string().max(200).regex(/^grundstueck:[\p{L}\p{N}_-]+(\.[\p{L}\p{N}_-]+)*$/u, texts.ruleReference)

const setback = z.strictObject({
  faktor: share,
  mindestens: share.max(100),
  schmale_wand: z.strictObject({ bis: share.max(100), mindestens: share.max(100) }).optional(),
  dach: z.array(z.strictObject({ ueber: z.number().min(0).max(90), anteil: share })).max(10).default([]),
  giebel_anteil: share,
  ueberstand_bis: share,
  aussen_bis: share,
  /** The line up to which the free area may reach; without it the boundary of the plot. */
  bis: ref.optional(),
})

const base = {
  id: z.string().min(1).max(100),
  titel: line,
  quelle: line,
  status: z.enum(['abgelesen', 'bestaetigt']),
  offene_punkte: z.array(z.string().min(1).max(100)).max(100).default([]),
  /** Kept in the file only. */
  notiz: z.string().optional().transform(() => undefined),
}
const soll = z.boolean().default(false)
const parts = z.array(z.enum(['haus', 'dach', 'terrassen', 'aussentreppen', 'nebengebaeude'])).min(1).default(['haus'])

const rule = z
  .discriminatedUnion('typ', [
    z.strictObject({ ...base, soll, typ: z.literal('max'), wert: numberMeasure, grenze: number, abstandsflaeche: setback.optional() }),
    z.strictObject({ ...base, soll, typ: z.literal('min'), wert: numberMeasure, grenze: number, abstandsflaeche: setback.optional() }),
    z.strictObject({ ...base, soll, typ: z.literal('genau'), wert: numberMeasure, ziel: number, toleranz: number.min(0).default(0), abstandsflaeche: setback.optional() }),
    z.strictObject({ ...base, soll, typ: z.literal('bereich'), wert: numberMeasure, von: number, bis: number, abstandsflaeche: setback.optional() }),
    z.strictObject({ ...base, soll, typ: z.literal('auswahl'), wert: anyMeasure, erlaubt: z.array(z.union([number, line])).min(1).max(100) }),
    z.strictObject({ ...base, soll, typ: z.literal('innerhalb_flaeche'), flaeche: ref, bauteile: parts }),
    z.strictObject({ ...base, soll, typ: z.literal('ausserhalb_flaeche'), flaeche: ref, bauteile: parts }),
    z.strictObject({ ...base, soll, typ: z.literal('auf_linie'), linie: ref, toleranz: number.min(0).default(0.01) }),
    z.strictObject({ ...base, typ: z.literal('hinweis'), text: z.string().min(1).max(5000) }),
  ])
  .superRefine((r, context) => {
    const wrong = (field: string, message: string) => context.addIssue({ code: 'custom', path: [field], message })
    if (r.typ === 'bereich' && r.bis < r.von) wrong('bis', texts.ruleRange)
    if (r.typ === 'auswahl') {
      const { text } = MEASURES[r.wert]
      if (r.erlaubt.some((e) => (typeof e === 'string') !== Boolean(text))) wrong('erlaubt', texts.ruleChoiceType)
      else if (r.wert === 'dachform' && r.erlaubt.some((e) => !(ROOF_FORMS as readonly unknown[]).includes(e))) wrong('erlaubt', texts.ruleForms(ROOF_FORMS))
    }
    if ('wert' in r && (r.wert === 'abstandsflaeche_reserve') !== ('abstandsflaeche' in r && r.abstandsflaeche !== undefined)) {
      wrong('abstandsflaeche', r.wert === 'abstandsflaeche_reserve' ? texts.ruleSetbackMissing : texts.ruleSetbackUnused)
    }
  })

export type Rule = z.infer<typeof rule>

const ruleFile = z.strictObject({ format: z.literal(1), regeln: z.array(rule).max(1000), notiz: z.unknown().optional() })
const setFile = z.strictObject({
  format: z.literal(1),
  land: z.string(),
  name: line,
  /** Which version of the law the rules were read from. */
  fassung: line,
  gebiete: z.record(z.string(), line),
  // Checked as rules after the choice of the area.
  regeln: z.array(z.looseObject({ gebiete: z.array(z.string()).optional() })).max(1000),
})

const twice = (rules: { id: string }[]) => duplicates(rules.map((r) => r.id)).map(texts.duplicateId)

export function parseRules(text: string): Result<Rule[]> {
  const result = parse(ruleFile, text, (file) => twice(file.regeln))
  return result.ok ? { ok: true, value: result.value.regeln } : result
}

export interface RuleSet {
  land: string
  name: string
  version: string
  /** What kind of area was chosen, in words. */
  area: string
  rules: Rule[]
}

/** The rules of a state that apply in one kind of area. */
export function parseRuleSet(text: string, gebiet: string): Result<RuleSet> {
  const file = parse(setFile, text, ({ gebiete, regeln }) =>
    regeln.flatMap((r) => r.gebiete ?? []).filter((g) => !Object.hasOwn(gebiete, g)).map(texts.unknownArea),
  )
  if (!file.ok) return file
  const { land, name, fassung, gebiete, regeln } = file.value
  if (!Object.hasOwn(gebiete, gebiet)) return { ok: false, errors: [texts.chooseArea(gebiet, Object.keys(gebiete))] }
  const chosen = regeln.filter((r) => !r.gebiete || r.gebiete.includes(gebiet)).map(({ gebiete: _, ...r }) => r)
  const rules = parseRules(JSON.stringify({ format: 1, regeln: chosen }))
  return rules.ok ? { ok: true, value: { land, name, version: fassung, area: gebiete[gebiet]!, rules: rules.value } } : rules
}

/** A rule with the file it comes from and the drawings it names; null for one that is missing. */
export type LoadedRule = Rule & { file: string; geometries: Record<string, Vec2[] | null> }

/** What a rule refers to in `grundstueck.json`. */
export function references(r: Rule): string[] {
  if ('flaeche' in r) return [r.flaeche]
  if ('linie' in r) return [r.linie]
  return 'abstandsflaeche' in r && r.abstandsflaeche?.bis ? [r.abstandsflaeche.bis] : []
}

const points = z.array(z.union([z.tuple([place, place]), z.tuple([place, place, z.number()])])).min(2).max(500)

/** The list of points at a path like `grundstueck:bebauungsplan.baufenster` in the raw plot file. */
export function reference(raw: unknown, name: string): Vec2[] | null {
  let at = raw
  for (const key of name.slice(name.indexOf(':') + 1).split('.')) {
    if (typeof at !== 'object' || at === null || !Object.hasOwn(at, key)) return null
    at = (at as Record<string, unknown>)[key]
  }
  const result = points.safeParse(at)
  return result.success ? result.data.map(([x, y]) => [x, y]) : null
}

/** Links between rules and points that lead nowhere. */
export const ruleHints = (rules: Rule[], all: Point[]): string[] => [
  ...all.flatMap((p) => p.regeln.filter((id) => !rules.some((r) => r.id === id)).map((id) => texts.pointRule(p.id, id))),
  ...rules.flatMap((r) => r.offene_punkte.filter((id) => !all.some((p) => p.id === id)).map((id) => texts.ruleLink(r.id, id))),
]

export type Outcome = 'eingehalten' | 'verletzt' | 'warnung' | 'unklar' | 'hinweis'

export interface RuleResult {
  id: string
  title: string
  source: string
  status: Rule['status']
  file: string
  outcome: Outcome
  /** What was measured, in words. */
  measured: string | null
  value: number | string | null
  valueText: string | null
  requiredText: string | null
  /** How much is wrong; 0 when kept, null when it cannot be said in a number. */
  deviation: number | null
  deviationText: string | null
  /** Why the result is unclear. */
  reasons: string[]
  /** More about the result, or the text of a hint. */
  text: string | null
}

interface Finding {
  measured: string
  value: number | string | null
  valueText: string | null
  requiredText: string
  deviation: number | null
  deviationText: string | null
  kept: boolean
  reason?: string | null
  text?: string
}

type Unit = (typeof MEASURES)[MeasureName]['unit']
const deviationIn = (unit: Unit, deviation: number) =>
  deviation > 0 && deviation < 0.001 ? texts.lessThan(formatMeasure(0.001, unit)) : formatMeasure(deviation, unit)

function checkValue(world: World, r: Extract<LoadedRule, { wert: MeasureName }>): Finding {
  const { label, unit } = MEASURES[r.wert]
  const show = (value: number | string) => formatMeasure(value, unit)
  const required = (() => {
    switch (r.typ) {
      case 'max': return texts.atMost(show(r.grenze))
      case 'min': return texts.atLeast(show(r.grenze))
      case 'genau': return texts.exactly(show(r.ziel), r.toleranz ? show(r.toleranz) : null)
      case 'bereich': return texts.between(show(r.von), show(r.bis))
      case 'auswahl': return texts.oneOf(r.erlaubt.map(show))
    }
  })()
  const frame = { measured: label, requiredText: required }
  const missing = (reason: string | null): Finding => ({ ...frame, value: null, valueText: null, deviation: null, deviationText: null, kept: false, reason })

  const setbackRule = 'abstandsflaeche' in r ? r.abstandsflaeche : undefined
  const until = setbackRule?.bis
  if (until && (r.geometries[until]?.length ?? 0) < 3) return missing(texts.noGeometry(until))
  if (until && crossesItself(r.geometries[until]!)) return missing(texts.zoneCrosses(until))
  const { value, reason, outside } = measure(world, r.wert, setbackRule, until ? r.geometries[until]! : undefined)
  if (value === null) return missing(reason)
  const found = { ...frame, value, valueText: show(value) }
  if (r.typ === 'auswahl') {
    const same = (e: number | string) =>
      typeof e === 'number' ? Math.abs(e - (value as number)) <= EPS : e.localeCompare(value as string, 'de', { sensitivity: 'accent' }) === 0
    return { ...found, deviation: null, deviationText: null, kept: r.erlaubt.some(same) }
  }
  const over = (n: number) => ({
    max: () => n - (r as { grenze: number }).grenze,
    min: () => (r as { grenze: number }).grenze - n,
    genau: () => Math.abs(n - (r as { ziel: number }).ziel) - (r as { toleranz: number }).toleranz,
    bereich: () => Math.max((r as { von: number }).von - n, n - (r as { bis: number }).bis),
  })[r.typ]()
  const wrong = over(value as number)
  const deviation = wrong <= EPS ? 0 : wrong
  // Whether such a part counts is for the authority to say, so it makes a kept rule unclear and nothing worse.
  const doubt = outside && deviation === 0 && over(outside.value) > EPS ? texts.outsideTooClose(outside.name, show(outside.value)) : null
  return { ...found, deviation, deviationText: deviation ? deviationIn(unit, deviation) : null, kept: deviation === 0, reason: doubt }
}

function checkZone(house: NonNullable<World['house']>, r: Extract<LoadedRule, { flaeche: string }>): Finding {
  const inside = r.typ === 'innerhalb_flaeche'
  const what = texts.ruleParts(r.bauteile as Part[])
  const frame = { measured: inside ? texts.areaOutside(what) : texts.areaInside(what), requiredText: texts.none }
  const missing = (reason: string): Finding => ({ ...frame, value: null, valueText: null, deviation: null, deviationText: null, kept: false, reason })
  const zone = r.geometries[r.flaeche]
  if (!zone) return missing(texts.noGeometry(r.flaeche))
  if (zone.length < 3 || Math.abs(signedArea(zone)) < 1e-3) return missing(texts.zoneWithoutArea(r.flaeche))
  if (crossesItself(zone)) return missing(texts.zoneCrosses(r.flaeche))
  const shapes: Vec2[][] = []
  for (const part of r.bauteile) {
    const found = outlines(house, part)
    if (!found) return missing(texts.noRoof)
    shapes.push(...found)
  }
  const area = shapes.length ? (inside ? areaOutside : areaInside)(shapes, zone) : 0
  // Clipping rounds to tenths of a micrometre along edges of some metres.
  const value = area < 1e-4 ? 0 : area
  const far = Math.max(0, ...shapes.flat().filter((p) => contains(zone, p) !== inside).map((p) => distanceToOutline(zone, p)))
  const shown = deviationIn('m²', value)
  return {
    ...frame, value, valueText: shown, deviation: value, deviationText: value ? shown : null, kept: value === 0,
    ...(value > 0 && far > 0.0005 && { text: texts.farthestCorner(format(far), inside) }),
  }
}

/**
 * Farthest distance of any place on a→b to the line; stops above `enough`.
 * Exact for a straight line. At a bent one within 5 mm, on sides over 20 m never too small.
 */
function awayFrom(path: Vec2[], a: Vec2, b: Vec2, enough: number): number {
  const segments = path.slice(1).map((p, i): [Vec2, Vec2] => [path[i]!, p])
  const away = (p: Vec2) => Math.min(...segments.map(([from, to]) => distanceToSegment(from, to, p)))
  const ends = Math.max(away(a), away(b))
  if (segments.length === 1 || ends > enough) return ends
  const steps = Math.min(2000, Math.max(1, Math.ceil(distance(a, b) / 0.01)))
  let worst = ends
  for (let i = 1; i < steps && worst <= enough; i++) worst = Math.max(worst, away(along(a, b, i / steps)))
  return worst + (steps === 2000 ? distance(a, b) / steps / 2 : 0)
}

function checkLine(house: NonNullable<World['house']>, r: Extract<LoadedRule, { linie: string }>): Finding {
  const frame = { measured: texts.sideFromLine, requiredText: texts.atMost(formatMeasure(r.toleranz, 'm')) }
  const path = r.geometries[r.linie]
  if (!path) return { ...frame, value: null, valueText: null, deviation: null, deviationText: null, kept: false, reason: texts.noGeometry(r.linie) }
  let best = { value: Infinity, text: '' }
  outlines(house, 'haus')!.forEach((outline, i) => {
    for (const [a, b] of edges(corners(outline))) {
      const value = awayFrom(path, a, b, best.value)
      if (value < best.value) best = { value, text: texts.lineSide(house.geschosse[i]!.name, format(distance(a, b))) }
    }
  })
  const { value, text } = best
  const over = value - r.toleranz
  const deviation = over <= EPS ? 0 : over
  return { ...frame, value, valueText: formatMeasure(value, 'm'), deviation, deviationText: deviation ? deviationIn('m', deviation) : null, kept: deviation === 0, text }
}

const SETTLED: readonly string[] = ['geklaert', 'verworfen']

/** Points linked from the rule or to it that leave the rule open. */
function openPoints(r: Rule, all: Point[]): string[] {
  const ids = new Set([...r.offene_punkte, ...all.filter((p) => p.regeln.includes(r.id)).map((p) => p.id)])
  return [...ids].flatMap((id) => {
    const found = all.find((p) => p.id === id)
    if (!found) return [texts.rulePointMissing(id)]
    return SETTLED.includes(found.status) ? [] : [texts.rulePointOpen(id, found.titel)]
  })
}

export function checkRules(world: World, rules: LoadedRule[], all: Point[]): RuleResult[] {
  return rules.map((r): RuleResult => {
    const reasons = openPoints(r, all)
    const frame = { id: r.id, title: r.titel, source: r.quelle, status: r.status, file: r.file }
    const nothing = { measured: null, value: null, valueText: null, requiredText: null, deviation: null, deviationText: null }
    if (r.typ === 'hinweis') return { ...frame, ...nothing, outcome: 'hinweis', reasons, text: r.text }
    if (!world.house) return { ...frame, ...nothing, outcome: 'unklar', reasons: [texts.noHouse, ...reasons], text: null }
    const { kept, reason, text, ...found } = 'wert' in r ? checkValue(world, r) : 'flaeche' in r ? checkZone(world.house, r) : checkLine(world.house, r)
    if (reason) reasons.unshift(reason)
    const outcome = reasons.length || found.value === null ? 'unklar' : kept ? 'eingehalten' : r.soll ? 'warnung' : 'verletzt'
    return { ...frame, ...found, outcome, reasons, text: text ?? null }
  })
}

/** Results for a loaded project. A point file that cannot be read may hold an open point, so nothing counts as kept then. */
export function checkState(world: World, { rules, points, unreadPoints }: { rules: LoadedRule[]; points: Point[]; unreadPoints: string[] }): RuleResult[] {
  const results = checkRules(world, rules, points)
  if (!unreadPoints.length) return results
  return results.map((r) => (r.outcome === 'eingehalten' ? { ...r, outcome: 'unklar', reasons: [texts.rulePointsUnread(unreadPoints)] } : r))
}

export interface ResultChange {
  id: string
  title: string
  before: string
  after: string
}

/** Rules whose result or value differs between two houses. */
export function compareResults(before: RuleResult[], after: RuleResult[]): ResultChange[] {
  const show = (r: RuleResult) => `${texts.outcomes[r.outcome]}${r.valueText === null ? '' : ` (${r.valueText})`}`
  return after.flatMap((now) => {
    const was = before.find((r) => r.id === now.id)
    return was && show(was) !== show(now) ? [{ id: now.id, title: now.title, before: show(was), after: show(now) }] : []
  })
}
