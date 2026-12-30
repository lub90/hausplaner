import { randomUUID } from 'node:crypto'
import { link, lstat, mkdir, readdir, rename, rm, writeFile } from 'node:fs/promises'
import { basename, join } from 'node:path'
import type { z } from 'zod'
import { editPoint, MAX_NOTE, parsePoint, pointSchema, type Point } from '../kern/notes.ts'
import { UserError } from './git.ts'
import { fingerprint, POINTS_FOLDER, readProjectFile, resolveInside, type ProjectStore } from './load.ts'
import { texts } from './texts.ts'

/** What the page may set. Number and date are the program's. */
export const pointInput = pointSchema.omit({ id: true, angelegt: true }).strict()
export type PointInput = z.infer<typeof pointInput>

const MAX_SLUG = 40

function slug(title: string): string {
  const letters: Record<string, string> = { ä: 'ae', ö: 'oe', ü: 'ue', ß: 'ss' }
  const plain = title
    .normalize('NFC')
    .toLowerCase()
    .replace(/[äöüß]/g, (letter) => letters[letter]!)
    .normalize('NFD')
    .replace(/[^a-z0-9]+/g, '-')
  return plain.slice(0, MAX_SLUG).replace(/^-+|-+$/g, '') || 'punkt'
}

function today(): string {
  const now = new Date()
  return [now.getFullYear(), now.getMonth() + 1, now.getDate()].map((n) => String(n).padStart(2, '0')).join('-')
}

const asUserError = (error: unknown): never => {
  if (error instanceof UserError) throw error
  const code = (error as NodeJS.ErrnoException).code
  throw new UserError(code ? texts.pointWrite(code) : (error as Error).message)
}

/** Refuses links: behind one lies another folder, whose files are not points. */
async function refuseLink(path: string) {
  if ((await lstat(path)).isSymbolicLink()) throw new UserError(texts.pointLink)
}

/** The new content of a file, refused when it could not be read again. */
function fitting(file: string | null, point: Point): string {
  let content: string
  try {
    content = editPoint(file, point)
  } catch (error) {
    return asUserError(error)
  }
  if (Buffer.byteLength(content) > MAX_NOTE) throw new UserError(texts.tooLarge(MAX_NOTE))
  return content
}

/** Writes aside and publishes the whole file at once, so that nobody ever reads half of it. */
async function publish(folder: string, content: string, put: (aside: string) => Promise<void>) {
  const aside = join(folder, `.${randomUUID()}.tmp`)
  try {
    await writeFile(aside, content, { flag: 'wx' })
    await put(aside)
  } catch (error) {
    asUserError(error)
  } finally {
    await rm(aside, { force: true })
  }
}

/** Writes points; the only project files the page can change besides saved states. */
export class PointWriter {
  readonly #store: ProjectStore
  #queue: Promise<unknown> = Promise.resolve()

  constructor(store: ProjectStore) {
    this.#store = store
  }

  /** Changes a known file, or creates one when `file` is null. `revision` is the state the change is based on. */
  save(file: string | null, revision: string | null, input: PointInput): Promise<{ file: string; id: string }> {
    const result = this.#queue.then(() => {
      const clean = { ...input, titel: input.titel.replace(/\s+/g, ' ').trim() }
      if (!clean.titel) throw new UserError(texts.pointTitle)
      return file === null ? this.#create(clean) : this.#change(file, revision, clean)
    })
    this.#queue = result.catch(() => {})
    return result
  }

  async #change(file: string, revision: string | null, input: PointInput) {
    const known = this.#store.state.points.find((p) => p.file === file)
    if (!known) throw new UserError(texts.pointUnknown)
    const text = await readProjectFile(this.#store.root, file, MAX_NOTE)
    if (!text.ok) throw new UserError(text.errors[0]!)
    const now = parsePoint(text.value)
    if (fingerprint(text.value) !== revision || !now.ok) throw new UserError(texts.pointChanged)
    const { id, angelegt } = now.value
    const folder = await this.#folder()
    const path = join(folder, basename(file))
    await refuseLink(path).catch(asUserError)
    await publish(folder, fitting(text.value, { ...input, id, angelegt }), (aside) => rename(aside, path))
    return { file, id }
  }

  /** The folder of the points, inside the project and not a link. */
  async #folder(): Promise<string> {
    const { root } = this.#store
    try {
      const folder = await resolveInside(root, POINTS_FOLDER)
      await refuseLink(join(root, POINTS_FOLDER))
      return folder
    } catch (error) {
      return asUserError(error)
    }
  }

  async #create(input: PointInput) {
    const { root, state } = this.#store
    await mkdir(join(root, POINTS_FOLDER)).catch((error) => {
      if ((error as NodeJS.ErrnoException).code !== 'EEXIST') asUserError(error)
    })
    const folder = await this.#folder()
    // Faulty files count too: their number is taken.
    const names = await readdir(folder).catch(asUserError)
    const numbers = [...state.points.map((p) => p.id), ...names].map((name) => Number(/^\d{1,9}/.exec(name)?.[0] ?? 0))
    const id = String(Math.max(0, ...numbers) + 1).padStart(3, '0')
    const name = `${id}-${slug(input.titel)}.md`
    const content = fitting(null, { ...input, id, angelegt: today() })
    await publish(folder, content, async (aside) => {
      // Unlike renaming, linking never replaces a file; some drives (exFAT) cannot link.
      await link(aside, join(folder, name)).catch((error: NodeJS.ErrnoException) => {
        if (error.code === 'EEXIST') throw error
        return writeFile(join(folder, name), content, { flag: 'wx' })
      })
    })
    return { file: `${POINTS_FOLDER}/${name}`, id }
  }
}
