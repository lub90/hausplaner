import { isUtf8 } from 'node:buffer'
import { execFile } from 'node:child_process'
import { createHash } from 'node:crypto'
import { constants } from 'node:fs'
import { access, readdir, readFile, realpath, stat } from 'node:fs/promises'
import { isAbsolute, join, relative, resolve, sep } from 'node:path'
import { byId, MAX_NOTE, noteHints, parsePoint, parseTalk, type Point, type Talk } from '../kern/notes.ts'
import { parseRules, parseRuleSet, reference, references, ruleHints, type LoadedRule, type Rule, type RuleSet } from '../kern/rules.ts'
import type { House, Place, Plot, Project, Surroundings } from '../kern/schema.ts'
import { misfits, misplaced, missingTextures } from '../kern/surroundings.ts'
import { texts as checkTexts } from '../kern/texts.ts'
import { parseHouse, parseModel, parsePlot, parseProject, parseSurroundings, type Result } from '../kern/validate.ts'
import { readImage, type ImageFile } from './images.ts'
import { texts } from './texts.ts'

export const MAX_BYTES = 5 * 1024 * 1024
/** All images are in the memory of the browser at once, with four bytes for each pixel; one shown in two ways even twice. */
const MAX_PIXELS_TOGETHER = 200_000_000
const MAX_FILES = 1000
export const POINTS_FOLDER = 'punkte'
const TALKS_FOLDER = 'gespraeche'
const RULES_FOLDER = 'regeln'
/** Rule sets that come with the program, one file per state. */
export const RULE_SETS = join(import.meta.dirname, '..', 'regelsaetze')
const PROJECT_FILE = 'projekt.json'

export interface FileProblem {
  file: string
  messages: string[]
  /** An earlier valid state of this file is still shown. */
  kept: boolean
}

/** Content of a file in a folder. */
interface Kept<T> {
  value: T
  revision: string
  current: boolean
}

/** A point or conversation with the file it comes from. */
interface Stored {
  file: string
  /** Fingerprint of the file; saving compares it. */
  revision: string
  /** False while an earlier valid state stands in for a faulty file. */
  current: boolean
}
export type StoredPoint = Point & Stored
export type StoredTalk = Talk & Stored

export const fingerprint = (text: string) => createHash('sha256').update(text).digest('hex')

/** What the browser gets. Holds the last valid state of every file, plus what is wrong now. */
export interface AppState {
  version: number
  name: string | null
  plot: Plot | null
  /** Without the paths of the images. */
  surroundings: Surroundings | null
  /** Detailed neighbours by their name. */
  models: Record<string, House>
  /** Address of every image that can be shown, by its id. */
  images: Record<string, string>
  /** `current` is false while an earlier valid house stands in for a file that is invalid now. */
  variants: { id: string; house: House | null; current: boolean }[]
  activeVariant: string | null
  points: StoredPoint[]
  talks: StoredTalk[]
  /** How much of a terrace counts as living area. */
  terraceShare: number
  /** For the position of the sun; null: the project does not say. */
  place: Place | null
  /** Files that may hold a point the program does not know. */
  unreadPoints: string[]
  /** Rules of the project, then those of the state's set. */
  rules: LoadedRule[]
  ruleSet: Omit<RuleSet, 'rules'> | null
  /** What a project can choose from. */
  knownRuleSets: string[]
  problems: FileProblem[]
  warnings: string[]
  /** Links between files that lead nowhere. */
  hints: string[]
}

export const isInside = (root: string, path: string) => {
  const rel = relative(root, path)
  return rel === '' || (!isAbsolute(rel) && rel !== '..' && !rel.startsWith(`..${sep}`))
}

const errorCode = (error: unknown) => (error as NodeJS.ErrnoException).code

/** Resolves a reference from a project file; refuses anything outside the project, also through links. */
export async function resolveInside(root: string, reference: string): Promise<string> {
  const realRoot = await realpath(root)
  const path = resolve(realRoot, reference)
  if (!isInside(realRoot, path)) throw new Error(texts.outside)
  const real = await realpath(path)
  if (!isInside(realRoot, real)) throw new Error(texts.outside)
  return real
}

export async function readProjectFile(root: string, reference: string, max = MAX_BYTES): Promise<Result<string>> {
  try {
    const path = await resolveInside(root, reference)
    if ((await stat(path)).size > max) return { ok: false, errors: [texts.tooLarge(max)] }
    const bytes = await readFile(path)
    // Other encodings would lose their umlauts, for good once the file is written back.
    if (!isUtf8(bytes)) return { ok: false, errors: [texts.notUtf8] }
    return { ok: true, value: bytes.toString('utf8') }
  } catch (error) {
    const code = errorCode(error)
    if (code === 'ENOENT') return { ok: false, errors: [texts.missingFile] }
    return { ok: false, errors: [code ? texts.unreadable(code) : (error as Error).message] }
  }
}

function hasPushLock(root: string): Promise<boolean> {
  return new Promise((done) => {
    // Asks git for the hook it would really run, wherever core.hooksPath points.
    const args = ['-C', root, 'rev-parse', '--git-path', 'hooks/pre-push']
    execFile('git', args, { windowsHide: true }, async (error, stdout) => {
      if (error) return done(false)
      try {
        const hook = resolve(root, stdout.trim())
        // Outside Windows git skips a hook that is not executable.
        await access(hook, constants.X_OK)
        done((await stat(hook)).isFile())
      } catch {
        done(false)
      }
    })
  })
}

function readableError(error: unknown): string {
  const code = errorCode(error)
  if (code === 'ENOENT') return texts.missingFile
  return code ? texts.unreadable(code) : (error as Error).message
}

const imagesOf = (surroundings: Surroundings) => [...surroundings.texturen, ...(surroundings.himmel?.bilder ?? [])]

const withoutPaths = (surroundings: Surroundings): Surroundings => ({
  ...surroundings,
  gebaeude: surroundings.gebaeude.map((b) => ({ ...b, modell: undefined })),
  texturen: surroundings.texturen.map((t) => ({ ...t, bild: '' })),
  himmel: surroundings.himmel && {
    ...surroundings.himmel,
    bilder: surroundings.himmel.bilder.map((b) => ({ ...b, bild: '' })),
  },
})

/** The sun needs no exact address: one decimal, some kilometres, is all the page gets to know. */
const roughly = (place: Place | null): Place | null =>
  place && { ...place, breite: Math.round(place.breite * 10) / 10, laenge: Math.round(place.laenge * 10) / 10 }

export class ProjectStore {
  readonly root: string
  #project: Project | null = null
  #plot: Plot | null = null
  #surroundings: Surroundings | null = null
  #houses = new Map<string, House | null>()
  /** By path. */
  #models = new Map<string, House | null>()
  /** The plot file with everything in it: rules name drawings there. */
  #rawPlot: unknown = null
  #points = new Map<string, Kept<Point>>()
  #talks = new Map<string, Kept<Talk>>()
  #rules = new Map<string, Kept<Rule[]>>()
  readonly #ruleSets: string
  #state: AppState = {
    version: 0,
    name: null,
    plot: null,
    surroundings: null,
    models: {},
    images: {},
    variants: [],
    activeVariant: null,
    points: [],
    talks: [],
    terraceShare: 0.25,
    place: null,
    unreadPoints: [],
    rules: [],
    ruleSet: null,
    knownRuleSets: [],
    problems: [],
    warnings: [],
    hints: [],
  }
  #queue: Promise<void> = Promise.resolve()

  constructor(root: string, ruleSets = RULE_SETS) {
    this.root = resolve(root)
    this.#ruleSets = ruleSets
  }

  get state(): AppState {
    return this.#state
  }

  /** Folder of a known variant, relative to the project, with forward slashes. */
  async folderOf(variant: string): Promise<string | null> {
    if (!this.#project || !this.#houses.has(variant)) return null
    try {
      const folder = await resolveInside(this.root, `${this.#project.varianten}/${variant}`)
      return relative(await realpath(this.root), folder).split(sep).join('/')
    } catch {
      return null
    }
  }

  /** An image the valid description names; checked again, because the file may have changed since. */
  async image(id: string): Promise<ImageFile | null> {
    const image = this.#surroundings && imagesOf(this.#surroundings).find((i) => i.id === id)
    if (!image) return null
    try {
      return await readImage(await resolveInside(this.root, image.bild), 'all')
    } catch {
      return null
    }
  }

  /** The variant's house as it is on disk now. */
  async readHouse(variant: string): Promise<Result<House>> {
    const text = await readProjectFile(this.root, `${this.#project?.varianten}/${variant}/haus.json`)
    return text.ok ? parseHouse(text.value) : text
  }

  /** Name on printed plans, and whether they say that they are confidential. */
  get printed(): { name: string; confidential: boolean } {
    return { name: this.#project?.name ?? '', confidential: this.#project?.vertraulich !== false }
  }

  /** Reads all files again. Calls run one after another. */
  reload(): Promise<void> {
    this.#queue = this.#queue
      .then(() => this.#load())
      .catch((error: Error) => {
        // Stay usable: the next reload may work again.
        const problems = [{ file: PROJECT_FILE, messages: [texts.internal(error.message)], kept: this.#plot !== null }]
        const variants = this.#state.variants.map((v) => ({ ...v, current: false }))
        this.#state = { ...this.#state, variants, version: this.#state.version + 1, problems }
      })
    return this.#queue
  }

  async #load() {
    const problems: FileProblem[] = []
    const read = async <T>(file: string, parse: (text: string) => Result<T>, last: T | null): Promise<T | null> => {
      const text = await readProjectFile(this.root, file)
      const result = text.ok ? parse(text.value) : text
      if (result.ok) return result.value
      problems.push({ file, messages: result.errors, kept: last !== null })
      return last
    }

    let readable = false
    const outdated = new Set<string>()
    const project = (this.#project = await read(PROJECT_FILE, parseProject, this.#project))
    if (project) {
      this.#plot = await read(
        project.grundstueck,
        (text) => {
          const plot = parsePlot(text)
          if (plot.ok) this.#rawPlot = JSON.parse(text.replace(/^\uFEFF/, ''))
          return plot
        },
        this.#plot,
      )
      this.#surroundings =
        project.umgebung === null ? null : await read(project.umgebung, parseSurroundings, this.#surroundings)
      const { names, problem } = await this.#variantNames(project.varianten)
      readable = !problem
      if (problem) problems.push(problem)
      for (const name of names) {
        const file = `${project.varianten}/${name}/haus.json`
        const before = problems.length
        this.#houses.set(name, await read(file, parseHouse, this.#houses.get(name) ?? null))
        if (problems.length > before) outdated.add(name)
      }
      // A removed variant folder is a decision, not a mistake.
      if (!problem) for (const name of [...this.#houses.keys()]) if (!names.includes(name)) this.#houses.delete(name)
      if (project.aktive_variante !== null && !this.#houses.has(project.aktive_variante)) {
        problems.push({ file: PROJECT_FILE, messages: [texts.activeVariantMissing(project.aktive_variante)], kept: false })
      }
    }

    this.#points = await this.#files(POINTS_FOLDER, /\.md$/i, parsePoint, this.#points, problems, MAX_NOTE)
    this.#talks = await this.#files(TALKS_FOLDER, /\.md$/i, parseTalk, this.#talks, problems, MAX_NOTE)
    this.#rules = await this.#files(RULES_FOLDER, /\.json$/i, parseRules, this.#rules, problems, MAX_BYTES)
    const points: StoredPoint[] = []
    for (const [file, { value, ...kept }] of this.#points) {
      const first = points.find((p) => p.id === value.id)
      if (first) problems.push({ file, messages: [texts.pointTwice(value.id, first.file)], kept: false })
      else points.push({ ...value, ...kept, file })
    }
    const unreadPoints = problems.map((p) => p.file).filter((file) => file === POINTS_FOLDER || file.startsWith(`${POINTS_FOLDER}/`))
    const talks = [...this.#talks].map(([file, { value, ...kept }]) => ({ ...value, ...kept, file })).sort((a, b) => b.datum.localeCompare(a.datum))
    const { rules, ruleSet, knownRuleSets } = await this.#allRules(project, problems)

    const images: [string, string][] = []
    const models: [string, House][] = []
    const surroundings = this.#surroundings
    const paths = new Set(surroundings?.gebaeude.flatMap((b) => b.modell ?? []))
    for (const path of [...this.#models.keys()]) if (!paths.has(path)) this.#models.delete(path)
    for (const path of paths) this.#models.set(path, await read(path, parseModel, this.#models.get(path) ?? null))
    if (surroundings) {
      const messages = this.#plot ? misfits(surroundings, this.#plot) : []
      for (const { name, modell } of surroundings.gebaeude) {
        const model = modell === undefined ? null : this.#models.get(modell)
        if (!model) continue
        models.push([name, model])
        const footprint = this.#plot?.nachbargebaeude.find((b) => b.name === name)?.grundriss
        if (footprint && misplaced(model, footprint)) messages.push(checkTexts.misplacedModel(name))
      }
      let pixels = 0
      for (const { id, bild } of imagesOf(surroundings)) {
        try {
          const { size, changed, ...found } = await readImage(await resolveInside(this.root, bild), 'head')
          if (pixels + found.pixels > MAX_PIXELS_TOGETHER) throw new Error(texts.tooManyPixelsTogether)
          pixels += found.pixels
          // Changes with the file, so the view loads exactly the changed images again.
          const version = createHash('sha256').update(JSON.stringify([bild, size, changed])).digest('hex').slice(0, 16)
          images.push([id, `/api/bild?${new URLSearchParams({ id, v: version })}`])
        } catch (error) {
          messages.push(texts.image(id, readableError(error)))
        }
      }
      if (messages.length) problems.push({ file: this.#project?.umgebung ?? 'umgebung', messages, kept: false })
    }
    for (const [name, house] of this.#houses) {
      const messages = house ? missingTextures(house, surroundings) : []
      if (messages.length) problems.push({ file: `${this.#project?.varianten}/${name}/haus.json`, messages, kept: false })
    }

    const warnings = project?.vertraulich !== false && !(await hasPushLock(this.root)) ? [texts.noPushLock] : []
    const variants = [...this.#houses].map(([id, house]) => ({ id, house, current: house !== null && !outdated.has(id) && readable })).sort((a, b) => a.id.localeCompare(b.id))
    const wanted = project?.aktive_variante
    this.#state = {
      version: this.#state.version + 1,
      name: project?.name ?? null,
      plot: this.#plot,
      surroundings: surroundings && withoutPaths(surroundings),
      models: Object.fromEntries(models),
      images: Object.fromEntries(images),
      variants,
      activeVariant: variants.some((v) => v.id === wanted) ? wanted! : (variants[0]?.id ?? null),
      points: points.sort(byId),
      talks,
      terraceShare: project?.terrassen_anteil ?? this.#state.terraceShare,
      place: project ? roughly(project.standort) : this.#state.place,
      unreadPoints,
      rules,
      ruleSet,
      knownRuleSets,
      problems,
      warnings,
      hints: [...noteHints(points, talks, variants), ...ruleHints(rules, points)],
    }
  }

  /** The project's rules and those of the chosen state. A project rule replaces the state's rule with the same id. */
  async #allRules(project: Project | null, problems: FileProblem[]): Promise<Pick<AppState, 'rules' | 'ruleSet' | 'knownRuleSets'>> {
    const rules: LoadedRule[] = []
    const add = (rule: Rule, file: string) =>
      rules.push({ ...rule, file, geometries: Object.fromEntries(references(rule).map((name) => [name, reference(this.#rawPlot, name)])) })
    for (const [file, { value }] of this.#rules) {
      for (const rule of value) {
        const first = rules.find((r) => r.id === rule.id)
        if (first) problems.push({ file, messages: [texts.ruleTwice(rule.id, first.file)], kept: false })
        else add(rule, file)
      }
    }
    const files = await readdir(this.#ruleSets).catch(() => [])
    const knownRuleSets = files.filter((name) => name.endsWith('.json')).map((name) => name.slice(0, -'.json'.length)).sort()
    const wanted = project?.regelsatz
    if (!wanted) return { rules, ruleSet: null, knownRuleSets }
    const refuse = (messages: string[]) => {
      problems.push({ file: PROJECT_FILE, messages: messages.map(texts.ruleSet), kept: false })
      return { rules, ruleSet: null, knownRuleSets }
    }
    // Only a name from the list becomes a path.
    if (!knownRuleSets.includes(wanted.land)) return refuse([texts.ruleSetUnknown(wanted.land, knownRuleSets)])
    const text = await readProjectFile(this.#ruleSets, `${wanted.land}.json`)
    const set = text.ok ? parseRuleSet(text.value, wanted.gebiet) : text
    if (!set.ok) return refuse(set.errors)
    const { rules: general, ...ruleSet } = set.value
    const own = new Set(rules.map((r) => r.id))
    for (const rule of general) if (!own.has(rule.id)) add(rule, texts.ruleSetName(ruleSet.name))
    return { rules, ruleSet, knownRuleSets }
  }

  /** All files of a folder with a fitting name; for a faulty one its last valid state. */
  async #files<T>(folder: string, fitting: RegExp, parse: (text: string) => Result<T>, last: Map<string, Kept<T>>, problems: FileProblem[], max: number) {
    const result = new Map<string, Kept<T>>()
    let names: string[]
    try {
      names = (await readdir(await resolveInside(this.root, folder))).filter((name) => !name.startsWith('.') && fitting.test(name)).sort()
    } catch (error) {
      const code = errorCode(error)
      if (code === 'ENOENT') return result
      problems.push({ file: folder, messages: [code ? texts.unreadable(code) : (error as Error).message], kept: last.size > 0 })
      return new Map([...last].map(([file, kept]) => [file, { ...kept, current: false }]))
    }
    if (names.length > MAX_FILES) problems.push({ file: folder, messages: [texts.tooManyFiles(MAX_FILES)], kept: false })
    for (const name of names.slice(0, MAX_FILES)) {
      const file = `${folder}/${name}`
      const text = await readProjectFile(this.root, file, max)
      const content = text.ok ? parse(text.value) : text
      if (text.ok && content.ok) {
        result.set(file, { value: content.value as T, revision: fingerprint(text.value), current: true })
        continue
      }
      const before = last.get(file)
      if (!content.ok) problems.push({ file, messages: content.errors, kept: before !== undefined })
      if (before) result.set(file, { ...before, current: false })
    }
    return result
  }

  async #variantNames(folder: string): Promise<{ names: string[]; problem?: FileProblem }> {
    try {
      const path = await resolveInside(this.root, folder)
      const entries = await readdir(path, { withFileTypes: true })
      return { names: entries.filter((e) => e.isDirectory() && !e.name.startsWith('.')).map((e) => e.name) }
    } catch (error) {
      const code = errorCode(error)
      const message = code === 'ENOENT' ? texts.missingFile : code ? texts.unreadable(code) : (error as Error).message
      return { names: [], problem: { file: folder, messages: [message], kept: [...this.#houses.values()].some((h) => h !== null) } }
    }
  }
}
