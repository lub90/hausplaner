import { randomUUID } from 'node:crypto'
import { mkdir, readdir, rename, rm, writeFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import type { z } from 'zod'
import { editPoint, parsePoint, pointSchema } from '../kern/notes.ts'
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
  const code = (error as NodeJS.ErrnoException).code
  throw new UserError(code ? texts.pointWrite(code) : (error as Error).message)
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
    const clean = { ...input, titel: input.titel.replace(/\s+/g, ' ').trim() || '?' }
    const result = this.#queue.then(() => (file === null ? this.#create(clean) : this.#change(file, revision, clean)))
    this.#queue = result.catch(() => {})
    return result
  }

  async #change(file: string, revision: string | null, input: PointInput) {
    const known = this.#store.state.points.find((p) => p.file === file)
    if (!known) throw new UserError(texts.pointUnknown)
    const text = await readProjectFile(this.#store.root, file)
    if (!text.ok) throw new UserError(text.errors[0]!)
    const now = parsePoint(text.value)
    if (fingerprint(text.value) !== revision || !now.ok) throw new UserError(texts.pointChanged)
    const { id, angelegt } = now.value
    const path = await resolveInside(this.#store.root, file).catch(asUserError)
    // Written aside and swapped, so that nobody ever reads half a file.
    const aside = join(dirname(path), `.${randomUUID()}.tmp`)
    try {
      await writeFile(aside, editPoint(text.value, { ...input, id, angelegt }), { flag: 'wx' })
      await rename(aside, path)
    } catch (error) {
      await rm(aside, { force: true })
      asUserError(error)
    }
    return { file, id }
  }

  async #create(input: PointInput) {
    const { root, state } = this.#store
    let folder: string
    try {
      folder = await resolveInside(root, POINTS_FOLDER)
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'ENOENT') return asUserError(error)
      await mkdir(join(root, POINTS_FOLDER)).catch(asUserError)
      folder = await resolveInside(root, POINTS_FOLDER).catch(asUserError)
    }
    // Faulty files count too: their number is taken.
    const names = await readdir(folder).catch(asUserError)
    const numbers = [...state.points.map((p) => p.id), ...names].map((name) => Number(/^\d{1,9}/.exec(name)?.[0] ?? 0))
    const id = String(Math.max(0, ...numbers) + 1).padStart(3, '0')
    const name = `${id}-${slug(input.titel)}.md`
    await writeFile(join(folder, name), editPoint(null, { ...input, id, angelegt: today() }), { flag: 'wx' }).catch(asUserError)
    return { file: `${POINTS_FOLDER}/${name}`, id }
  }
}
