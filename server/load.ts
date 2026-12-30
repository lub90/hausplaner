import { execFile } from 'node:child_process'
import { createHash } from 'node:crypto'
import { constants } from 'node:fs'
import { access, readdir, readFile, realpath, stat } from 'node:fs/promises'
import { isAbsolute, relative, resolve, sep } from 'node:path'
import type { House, Plot, Project, Surroundings } from '../kern/schema.ts'
import { misfits, misplaced } from '../kern/surroundings.ts'
import { texts as checkTexts } from '../kern/texts.ts'
import { parseHouse, parseModel, parsePlot, parseProject, parseSurroundings, type Result } from '../kern/validate.ts'
import { readImage, type ImageFile } from './images.ts'
import { texts } from './texts.ts'

const MAX_BYTES = 5 * 1024 * 1024
/** All images are in the memory of the browser at once, with four bytes for each pixel; one shown in two ways even twice. */
const MAX_PIXELS_TOGETHER = 200_000_000
const PROJECT_FILE = 'projekt.json'

export interface FileProblem {
  file: string
  messages: string[]
  /** An earlier valid state of this file is still shown. */
  kept: boolean
}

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
  variants: { id: string; house: House | null }[]
  activeVariant: string | null
  problems: FileProblem[]
  warnings: string[]
}

const isInside = (root: string, path: string) => {
  const rel = relative(root, path)
  return rel === '' || (!isAbsolute(rel) && rel !== '..' && !rel.startsWith(`..${sep}`))
}

const errorCode = (error: unknown) => (error as NodeJS.ErrnoException).code

/** Resolves a reference from a project file; refuses anything outside the project, also through links. */
async function resolveInside(root: string, reference: string): Promise<string> {
  const realRoot = await realpath(root)
  const path = resolve(realRoot, reference)
  if (!isInside(realRoot, path)) throw new Error(texts.outside)
  const real = await realpath(path)
  if (!isInside(realRoot, real)) throw new Error(texts.outside)
  return real
}

async function readProjectFile(root: string, reference: string): Promise<Result<string>> {
  try {
    const path = await resolveInside(root, reference)
    if ((await stat(path)).size > MAX_BYTES) return { ok: false, errors: [texts.tooLarge] }
    return { ok: true, value: await readFile(path, 'utf8') }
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

export class ProjectStore {
  readonly root: string
  #project: Project | null = null
  #plot: Plot | null = null
  #surroundings: Surroundings | null = null
  #houses = new Map<string, House | null>()
  /** By path. */
  #models = new Map<string, House | null>()
  #state: AppState = {
    version: 0,
    name: null,
    plot: null,
    surroundings: null,
    models: {},
    images: {},
    variants: [],
    activeVariant: null,
    problems: [],
    warnings: [],
  }
  #queue: Promise<void> = Promise.resolve()

  constructor(root: string) {
    this.root = resolve(root)
  }

  get state(): AppState {
    return this.#state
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

  /** Reads all files again. Calls run one after another. */
  reload(): Promise<void> {
    this.#queue = this.#queue
      .then(() => this.#load())
      .catch((error: Error) => {
        // Stay usable: the next reload may work again.
        const problems = [{ file: PROJECT_FILE, messages: [texts.internal(error.message)], kept: this.#plot !== null }]
        this.#state = { ...this.#state, version: this.#state.version + 1, problems }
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

    const project = (this.#project = await read(PROJECT_FILE, parseProject, this.#project))
    if (project) {
      this.#plot = await read(project.grundstueck, parsePlot, this.#plot)
      this.#surroundings =
        project.umgebung === null ? null : await read(project.umgebung, parseSurroundings, this.#surroundings)
      const { names, problem } = await this.#variantNames(project.varianten)
      if (problem) problems.push(problem)
      for (const name of names) {
        const file = `${project.varianten}/${name}/haus.json`
        this.#houses.set(name, await read(file, parseHouse, this.#houses.get(name) ?? null))
      }
      // A removed variant folder is a decision, not a mistake.
      if (!problem) for (const name of [...this.#houses.keys()]) if (!names.includes(name)) this.#houses.delete(name)
      if (project.aktive_variante !== null && !this.#houses.has(project.aktive_variante)) {
        problems.push({ file: PROJECT_FILE, messages: [texts.activeVariantMissing(project.aktive_variante)], kept: false })
      }
    }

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

    const warnings = project?.vertraulich !== false && !(await hasPushLock(this.root)) ? [texts.noPushLock] : []
    const variants = [...this.#houses].map(([id, house]) => ({ id, house })).sort((a, b) => a.id.localeCompare(b.id))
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
      problems,
      warnings,
    }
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
