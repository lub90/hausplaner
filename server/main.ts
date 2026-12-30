import { join } from 'node:path'
import type { AddressInfo } from 'node:net'
import { readArgs, type Args } from './args.ts'
import { createAppServer, listen } from './http.ts'
import { ProjectStore } from './load.ts'
import { States } from './states.ts'
import { print, printError } from './print.ts'
import { texts } from './texts.ts'
import { watchProject } from './watch.ts'

let args: Args
try {
  args = readArgs(process.argv.slice(2))
} catch (error) {
  printError((error as Error).message)
  process.exit(1)
}

const store = new ProjectStore(args.project)
await store.reload()
const { server, announce } = createAppServer(store, join(import.meta.dirname, '..', 'dist'), new States(store))

watchProject(args.project, async () => {
  await store.reload()
  report()
  announce()
})

function report() {
  for (const { file, messages } of store.state.problems) for (const m of messages) printError(texts.bad(file, m))
}

server.on('error', (error: NodeJS.ErrnoException) => {
  printError(error.code === 'EADDRINUSE' ? texts.portInUse(args.port) : error.message)
  process.exit(1)
})
listen(server, args.port, () => {
  report()
  for (const warning of store.state.warnings) console.warn(texts.warning(warning))
  print(texts.running(store.state.name ?? args.project, `http://127.0.0.1:${(server.address() as AddressInfo).port}`))
})
