import { existsSync, realpathSync } from 'node:fs'
import { mkdir, mkdtemp, writeFile } from 'node:fs/promises'
import type { Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import { tmpdir } from 'node:os'
import { basename, dirname, join, resolve } from 'node:path'
import { setTimeout as sleep } from 'node:timers/promises'
import type { Browser } from './browser.ts'
import { git, type GitCommand } from './git.ts'
import { listen } from './http.ts'
import { isInside } from './load.ts'
import { texts } from './texts.ts'

// The steps of `npm run bild` behind its arguments (server/picture-command.ts).

/** Without any view asked for. */
export const FOUR_SIDES = ['aussen=sued', 'aussen=west', 'aussen=nord', 'aussen=ost']
/** The eye adapts to the light of a new place over about a second; so many pictures of the view are enough for it. */
const FRAMES = 30

/** The folder as it really is, also when its last parts do not exist yet. */
function realFolder(path: string): string {
  return existsSync(path) ? realpathSync(path) : join(realFolder(dirname(path)), basename(path))
}

/** What tells the repository of a folder: its git folder, the same for all worktrees, and its first commits, the same for all clones except shallow ones. */
async function repositoryOf(folder: string): Promise<string[]> {
  let existing = folder
  while (!existsSync(existing)) existing = dirname(existing)
  const ask = (command: GitCommand, ...args: string[]) => git(existing, command, args).then((text) => text.trim().split('\n').filter(Boolean), () => [])
  const [folders, commits] = await Promise.all([ask('rev-parse', '--path-format=absolute', '--git-common-dir'), ask('log', '--all', '--max-parents=0', '--format=%H')])
  return [...folders.map((path) => realpathSync(path)), ...commits]
}

/** Whether a folder lies inside the program or in another worktree or clone of its repository, also through links. */
export async function isPublic(program: string, folder: string): Promise<boolean> {
  const [own, target] = [realpathSync(program), realFolder(resolve(folder))]
  if (isInside(own, target)) return true
  const [ours, theirs] = await Promise.all([repositoryOf(own), repositoryOf(target)])
  return ours.some((sign) => theirs.includes(sign))
}

/** Runs a server on a free port for as long as the work takes, also when the work fails. */
export async function whileServing(server: Server, work: (origin: string) => Promise<void>) {
  await new Promise<void>((done, fail) => {
    server.once('error', fail)
    listen(server, 0, done)
  })
  try {
    await work(`http://127.0.0.1:${(server.address() as AddressInfo).port}/`)
  } finally {
    server.close()
    server.closeAllConnections()
  }
}

/** `aussen=sued&blick=10` as part of a file name. */
const fileName = (view: string) => [...new URLSearchParams(view).values()].join('-').replace(/[^\p{L}\p{N}.-]+/gu, '_').slice(0, 60)

async function until<T>(seconds: number, look: () => Promise<T>, good: (value: T) => boolean): Promise<T> {
  const end = performance.now() + seconds * 1000
  for (;;) {
    const value = await look()
    if (good(value) || performance.now() > end) return value
    await sleep(250)
  }
}

export interface Job {
  /** Address of the running server. */
  origin: string
  variant: string
  /** Viewpoints that were checked before. */
  views: string[]
  /** Where the pictures go; undefined: a new temporary folder. */
  folder?: string | undefined
  /** Seconds to wait for the calculated light. */
  patience: number
  /** Seconds to wait for the page to reach a viewpoint. */
  loading?: number
  say(line: string): void
}

/** Takes the pictures one after another with an opened browser; the caller closes it. */
export async function takePictures(browser: Pick<Browser, 'open' | 'evaluate' | 'picture'>, { origin, variant, views, folder, patience, loading = 60, say }: Job) {
  const addresses = views.map((view) => `#${view}&${new URLSearchParams({ variante: variant })}`)
  await browser.open(origin + addresses[0])
  const target = folder === undefined ? await mkdtemp(join(tmpdir(), 'hausplaner-bilder-')) : resolve(folder)
  await mkdir(target, { recursive: true })
  // Before the first picture, so it is also said when the rest fails or is interrupted.
  if (folder === undefined) say(texts.pictureDelete(target))
  let light = 0
  for (const [i, address] of addresses.entries()) {
    if (i > 0) await browser.evaluate(`void (location.hash = ${JSON.stringify(address)})`)
    // The page writes the address as it understood it, so both are compared after decoding.
    const same = `new URLSearchParams((document.body?.dataset.ansicht ?? '').slice(1)).toString() === new URLSearchParams(${JSON.stringify(address.slice(1))}).toString()`
    if (!(await until(loading, () => browser.evaluate<boolean>(same), Boolean))) throw new Error(texts.browserSlow('Ansicht'))
    const wrong = await browser.evaluate<string>('document.body.dataset.fehler')
    if (wrong) throw new Error(texts.picturePage(wrong))
    // Calculated once for all places.
    if (i === 0) light = await until(patience, () => browser.evaluate<number>('Number(document.body.dataset.licht ?? 0)'), (share) => share >= 1 || share < 0)
    await browser.evaluate(`document.body.classList.add('bild'), new Promise((done) => { let left = ${FRAMES}; const next = () => (left-- > 0 ? requestAnimationFrame(next) : done()); next() })`)
    const file = join(target, `${String(i + 1).padStart(2, '0')}-${fileName(views[i]!)}.png`)
    await writeFile(file, await browser.picture())
    say(texts.picture(file, views[i]!))
  }
  say(texts.pictureLight(light))
}
