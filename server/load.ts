import { isUtf8 } from 'node:buffer'
import { execFile } from 'node:child_process'
import { createHash } from 'node:crypto'
import { constants } from 'node:fs'
import { access, readdir, readFile, realpath, stat } from 'node:fs/promises'
import { isAbsolute, relative, resolve, sep } from 'node:path'
import { byId, MAX_NOTE, noteHints, parsePoint, parseTalk, type Point, type Talk } from '../kern/notes.ts'
import type { House, Plot, Project, Surroundings } from '../kern/schema.ts'
import { misfits } from '../kern/surroundings.ts'
import { parseHouse, parsePlot, parseProject, parseSurroundings, type Result } from '../kern/validate.ts'
import { readImage, type ImageFile } from './images.ts'
import { texts } from './texts.ts'

export const MAX_BYTES = 5 * 1024 * 1024
/** All images are in the memory of the browser at once, with four bytes for each pixel; one shown in two ways even twice. */
const MAX_PIXELS_TOGETHER = 200_000_000
const MAX_NOTES = 1000
export const POINTS_FOLDER = 'punkte'
const TALKS_FOLDER = 'gespraeche'
const PROJECT_FILE = 'projekt.json'

export interface FileProblem {
  file: string
  messages: string[]
  /** An earlier valid state of this file is still shown. */
  kept: boolean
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
  /** Address of every image that can be shown, by its id. */
  images: Record<string, string>
  /** `current` is false while an earlier valid house stands in for a file that is invalid now. */
  variants: { id: string; house: House | null; current: boolean }[]
  activeVariant: string | null
  points: StoredPoint[]
  talks: StoredTalk[]
  problems: FileProblem[]
  warnings: string[]
  /** Links between files that lead nowhere. */
  hints: string[]
}

const isInside = (root: string, path: string) => {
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
  texturen: surroundings.texturen.map((t) => ({ ...t, bild: '' })),
  himmel: surroundings.himmel && {
    ...surroundings.himmel,
    bilder: surroundings.himmel.bilder.map((b) => ({ ...b, bild: '' })),
  },
})

export class ProjectStore {
  readonly root: string
  #project: Project | null = null
  #plot: Plot | null = null
  #surroundings: Surroundings | null = null
  #houses = new Map<string, House | null>()
  #points = new Map<string, StoredPoint>()
  #talks = new Map<string, StoredTalk>()
  #state: AppState = {
    version: 0,
    name: null,
    plot: null,
    surroundings: null,
    images: {},
    variants: [],
    activeVariant: null,
    points: [],
    talks: [],
    problems: [],
    warnings: [],
    hints: [],
  }
  #queue: Promise<void> = Promise.resolve()

  constructor(root: string) {
    this.root = resolve(root)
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
      this.#plot = await read(project.grundstueck, parsePlot, this.#plot)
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

    this.#points = await this.#notes(POINTS_FOLDER, parsePoint, this.#points, problems)
    this.#talks = await this.#notes(TALKS_FOLDER, parseTalk, this.#talks, problems)
    const points: StoredPoint[] = []
    for (const point of this.#points.values()) {
      const first = points.find((p) => p.id === point.id)
      if (first) problems.push({ file: point.file, messages: [texts.pointTwice(point.id, first.file)], kept: false })
      else points.push(point)
    }
    const talks = [...this.#talks.values()].sort((a, b) => b.datum.localeCompare(a.datum))

    const images: [string, string][] = []
    const surroundings = this.#surroundings
    if (surroundings) {
      const messages = this.#plot ? misfits(surroundings, this.#plot) : []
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

    const warnings = project?.vertraulich !== false && !(await hasPushLock(this.root)) ? [texts.noPushLock] : []
    const variants = [...this.#houses].map(([id, house]) => ({ id, house, current: house !== null && !outdated.has(id) && readable })).sort((a, b) => a.id.localeCompare(b.id))
    const wanted = project?.aktive_variante
    this.#state = {
      version: this.#state.version + 1,
      name: project?.name ?? null,
      plot: this.#plot,
      surroundings: surroundings && withoutPaths(surroundings),
      images: Object.fromEntries(images),
      variants,
      activeVariant: variants.some((v) => v.id === wanted) ? wanted! : (variants[0]?.id ?? null),
      points: points.sort(byId),
      talks,
      problems,
      warnings,
      hints: noteHints(points, talks, variants),
    }
  }

  /** All Markdown files of a folder; for a faulty one its last valid state. */
  async #notes<T>(folder: string, parse: (text: string) => Result<T>, last: Map<string, T & Stored>, problems: FileProblem[]) {
    const result = new Map<string, T & Stored>()
    let names: string[]
    try {
      names = (await readdir(await resolveInside(this.root, folder))).filter((name) => /^[^.].*\.md$/i.test(name)).sort()
    } catch (error) {
      const code = errorCode(error)
      if (code === 'ENOENT') return result
      problems.push({ file: folder, messages: [code ? texts.unreadable(code) : (error as Error).message], kept: last.size > 0 })
      return new Map([...last].map(([file, note]) => [file, { ...note, current: false }]))
    }
    if (names.length > MAX_NOTES) problems.push({ file: folder, messages: [texts.tooManyFiles(MAX_NOTES)], kept: false })
    for (const name of names.slice(0, MAX_NOTES)) {
      const file = `${folder}/${name}`
      const text = await readProjectFile(this.root, file, MAX_NOTE)
      const note = text.ok ? parse(text.value) : text
      if (text.ok && note.ok) {
        result.set(file, { ...(note.value as T), file, revision: fingerprint(text.value), current: true })
        continue
      }
      const before = last.get(file)
      if (!note.ok) problems.push({ file, messages: note.errors, kept: before !== undefined })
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
