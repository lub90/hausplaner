import { existsSync, realpathSync } from 'node:fs'
import { mkdir, mkdtemp, writeFile } from 'node:fs/promises'
import type { AddressInfo } from 'node:net'
import { tmpdir } from 'node:os'
import { basename, dirname, join, resolve } from 'node:path'
import { setTimeout as sleep } from 'node:timers/promises'
import { parseArgs } from 'node:util'
import { parseViewpoint, poseFor } from '../kern/viewpoint.ts'
import { createWorld } from '../kern/walk.ts'
import { projectFolder } from './args.ts'
import { Browser, findBrowser } from './browser.ts'
import { createAppServer, listen } from './http.ts'
import { isInside, ProjectStore } from './load.ts'
import { print, printError } from './print.ts'
import { States } from './states.ts'
import { texts } from './texts.ts'

// Pictures of the 3D view for Claude Code (docs/architekt-mit-claude.md).

const PROGRAM = join(import.meta.dirname, '..')
const FOUR_SIDES = ['aussen=sued', 'aussen=west', 'aussen=nord', 'aussen=ost']
const MOST = 20
const LOADING = 60
/** The eye adapts to the light of a new place over about a second; so many pictures of the view are enough for it. */
const FRAMES = 30

/** The folder as it really is, also when its last parts do not exist yet. */
function realFolder(path: string): string {
  return existsSync(path) ? realpathSync(path) : join(realFolder(dirname(path)), basename(path))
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

async function main() {
  const { values } = parseArgs({
    args: process.argv.slice(2),
    options: { projekt: { type: 'string' }, variante: { type: 'string' }, ansicht: { type: 'string', multiple: true }, ordner: { type: 'string' }, warten: { type: 'string', default: '60' } },
  })
  if (!values.projekt) throw new Error(texts.pictureUsage)
  const patience = Number(values.warten)
  if (!/^\d+$/.test(values.warten) || patience > 600) throw new Error(texts.pictureWait)
  const views = values.ansicht ?? FOUR_SIDES
  if (views.length > MOST) throw new Error(texts.tooManyPictures(MOST))
  if (values.ordner !== undefined && isInside(realpathSync(PROGRAM), realFolder(resolve(values.ordner)))) throw new Error(texts.pictureInProgram)

  const store = new ProjectStore(projectFolder(values.projekt))
  await store.reload()
  const { plot, variants, activeVariant, problems } = store.state
  for (const { file, messages } of problems) for (const m of messages) printError(texts.bad(file, m))
  const id = values.variante ?? activeVariant
  if (id === null) throw new Error(texts.noVariants)
  const variant = variants.find((v) => v.id === id)
  if (!variant) throw new Error(texts.unknownVariant(id))
  if (!variant.house || !plot) throw new Error(texts.pictureNoHouse(id))
  const world = createWorld(plot, variant.house)
  // All of them before the browser starts, which takes a while.
  const addresses = views.map((view) => {
    const read = parseViewpoint(view)
    if (!read.ok) throw new Error(read.errors.join(' '))
    if (read.value.variant !== null) throw new Error(texts.pictureVariant)
    if (!poseFor(world, read.value)) throw new Error(texts.pictureNoPlace(view))
    return `#${view}&${new URLSearchParams({ variante: id })}`
  })
  const program = findBrowser()
  if (!program) throw new Error(texts.noBrowser)

  const { server } = createAppServer(store, join(PROGRAM, 'dist'), new States(store))
  await new Promise<void>((done, fail) => {
    server.once('error', fail)
    listen(server, 0, done)
  })
  const browser = new Browser(program)
  try {
    await browser.open(`http://127.0.0.1:${(server.address() as AddressInfo).port}/${addresses[0]}`)
    const folder = values.ordner === undefined ? await mkdtemp(join(tmpdir(), 'hausplaner-bilder-')) : resolve(values.ordner)
    await mkdir(folder, { recursive: true })
    let light = 0
    for (const [i, address] of addresses.entries()) {
      if (i > 0) await browser.evaluate(`void (location.hash = ${JSON.stringify(address)})`)
      // The page writes the address as it understood it, so both are compared after decoding.
      const same = `new URLSearchParams((document.body?.dataset.ansicht ?? '').slice(1)).toString() === new URLSearchParams(${JSON.stringify(address.slice(1))}).toString()`
      if (!(await until(LOADING, () => browser.evaluate<boolean>(same), Boolean))) throw new Error(texts.browserSlow('Ansicht'))
      const wrong = await browser.evaluate<string>('document.body.dataset.fehler')
      if (wrong) throw new Error(texts.picturePage(wrong))
      // Calculated once for all places.
      if (i === 0) light = await until(patience, () => browser.evaluate<number>("Number(document.body.dataset.licht ?? 0)"), (share) => share >= 1 || share < 0)
      await browser.evaluate(`document.body.classList.add('bild'), new Promise((done) => { let left = ${FRAMES}; const next = () => (left-- > 0 ? requestAnimationFrame(next) : done()); next() })`)
      const file = join(folder, `${String(i + 1).padStart(2, '0')}-${fileName(views[i]!)}.png`)
      await writeFile(file, await browser.picture())
      print(texts.picture(file, views[i]!))
    }
    print(texts.pictureLight(light))
  } finally {
    await browser.close()
    server.close()
    server.closeAllConnections()
  }
}

main().catch((error: Error) => {
  const badOption = (error as NodeJS.ErrnoException).code?.startsWith('ERR_PARSE_ARGS')
  // The only text with lines of its own; nothing in it comes from a project.
  if (badOption || error.message === texts.pictureUsage) console.error(texts.pictureUsage)
  else printError(error.message)
  process.exitCode = 1
})
