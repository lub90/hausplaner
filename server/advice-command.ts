import { parseArgs } from 'node:util'
import { advise } from '../kern/advice.ts'
import { texts as common } from '../kern/texts.ts'
import { createWorld } from '../kern/walk.ts'
import { projectFolder } from './args.ts'
import { ProjectStore } from './load.ts'
import { print, printError } from './print.ts'
import { texts } from './texts.ts'

const labels = common.advice

async function main() {
  const { values } = parseArgs({ args: process.argv.slice(2), options: { projekt: { type: 'string' }, variante: { type: 'string' } } })
  if (!values.projekt) throw new Error(texts.adviceUsage)
  const store = new ProjectStore(projectFolder(values.projekt))
  await store.reload()
  const { plot, variants, activeVariant, problems } = store.state
  for (const { file, messages } of problems) for (const m of messages) printError(texts.bad(file, m))
  if (problems.length) process.exitCode = 1

  const id = values.variante ?? activeVariant
  if (id === null) throw new Error(texts.noVariants)
  const variant = variants.find((v) => v.id === id)
  if (!variant) throw new Error(texts.unknownVariant(id))
  const { house } = variant
  if (!house) return
  const all = advise(house, plot && createWorld(plot, house))
  print(texts.adviceFor(id))
  print(labels.about)
  for (const [topic, title] of Object.entries(labels.topics)) {
    console.log()
    print(title)
    for (const a of all) if (a.topic === topic) print(texts.advice(labels.kinds[a.kind], a.place, a.id, a.text))
  }
}

main().catch((error: Error) => {
  const badOption = (error as NodeJS.ErrnoException).code?.startsWith('ERR_PARSE_ARGS')
  printError(badOption ? texts.adviceUsage : error.message)
  process.exitCode = 1
})
