import { join } from 'node:path'
import { parseArgs } from 'node:util'
import { parseViewpoint, poseFor } from '../kern/viewpoint.ts'
import { createWorld } from '../kern/walk.ts'
import { projectFolder } from './args.ts'
import { Browser, findBrowser } from './browser.ts'
import { createAppServer } from './http.ts'
import { ProjectStore } from './load.ts'
import { FOUR_SIDES, isPublic, takePictures, whileServing } from './pictures.ts'
import { print, printError } from './print.ts'
import { States } from './states.ts'
import { texts } from './texts.ts'

// Pictures of the 3D view for Claude Code (docs/architekt-mit-claude.md).

const PROGRAM = join(import.meta.dirname, '..')
const MOST = 20

async function main() {
  const { values } = parseArgs({
    args: process.argv.slice(2),
    options: { projekt: { type: 'string' }, variante: { type: 'string' }, ansicht: { type: 'string', multiple: true }, ordner: { type: 'string' }, warten: { type: 'string', default: '120' } },
  })
  if (!values.projekt) throw new Error(texts.pictureUsage)
  const patience = Number(values.warten)
  if (!/^\d+$/.test(values.warten) || patience > 600) throw new Error(texts.pictureWait)
  const views = values.ansicht ?? FOUR_SIDES
  if (views.length > MOST) throw new Error(texts.tooManyPictures(MOST))
  if (values.ordner !== undefined && (await isPublic(PROGRAM, values.ordner))) throw new Error(texts.pictureInProgram)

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
  for (const view of views) {
    const read = parseViewpoint(view)
    if (!read.ok) throw new Error(read.errors.join(' '))
    if (read.value.variant !== null) throw new Error(texts.pictureVariant)
    if (!poseFor(world, read.value)) throw new Error(texts.pictureNoPlace(view))
  }
  const program = findBrowser()
  if (!program) throw new Error(texts.noBrowser)

  const { server } = createAppServer(store, join(PROGRAM, 'dist'), new States(store))
  await whileServing(server, async (origin) => {
    const browser = new Browser(program)
    // Interrupted with Ctrl+C or by closing the window: leave no browser and no profile behind.
    for (const [signal, status] of [['SIGINT', 130], ['SIGTERM', 143], ['SIGHUP', 129]] as const) {
      process.once(signal, () => {
        const left = browser.abandon()
        if (left) printError(texts.browserLeft(left))
        process.exit(status)
      })
    }
    try {
      await takePictures(browser, { origin, variant: id, views, folder: values.ordner, patience, say: print })
    } finally {
      await browser.close()
    }
  })
}

main().catch((error: Error) => {
  const badOption = (error as NodeJS.ErrnoException).code?.startsWith('ERR_PARSE_ARGS')
  // The only text with lines of its own; nothing in it comes from a project.
  if (badOption || error.message === texts.pictureUsage) console.error(texts.pictureUsage)
  else printError(error.message)
  process.exitCode = 1
})
