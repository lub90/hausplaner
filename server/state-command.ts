import { parseArgs } from 'node:util'
import { UserError } from './git.ts'
import { ProjectStore } from './load.ts'
import { projectFolder } from './args.ts'
import { States } from './states.ts'
import { print, printError } from './print.ts'
import { texts } from './texts.ts'

async function main() {
  const { values, positionals } = parseArgs({
    args: process.argv.slice(2),
    options: { projekt: { type: 'string' }, variante: { type: 'string' }, name: { type: 'string' }, stand: { type: 'string' } },
    allowPositionals: true,
  })
  const [task, ...rest] = positionals
  if (!values.projekt || !task || rest.length) throw new UserError(texts.stateUsage)
  const store = new ProjectStore(projectFolder(values.projekt))
  await store.reload()
  for (const { file, messages } of store.state.problems) for (const m of messages) printError(texts.bad(file, m))
  const variant = values.variante ?? store.state.activeVariant
  if (variant === null) throw new UserError(texts.noVariants)
  const states = new States(store)

  if (task === 'liste') {
    const { states: list, unsaved } = await states.list(variant)
    print(texts.stateList(variant, list.length))
    for (const s of list) print(texts.stateLine(s.commit.slice(0, 8), s.date, s.names, s.message))
    if (unsaved) print(texts.unsaved)
  } else if (task === 'speichern') {
    const { created, commit, name } = await states.save(variant, values.name)
    print(texts.saved(variant, commit.slice(0, 8), name, created))
  } else if (task === 'wiederherstellen' && values.stand) {
    const { changed, backup } = await states.restore(variant, await states.find(variant, values.stand))
    if (backup) print(texts.backup(backup.slice(0, 8)))
    print(changed ? texts.restored(variant, values.stand) : texts.alreadyThere)
  } else throw new UserError(texts.stateUsage)
}

main().catch((error: Error) => {
  const badOption = (error as NodeJS.ErrnoException).code?.startsWith('ERR_PARSE_ARGS')
  // The only text with lines of its own; nothing in it comes from a project.
  if (badOption || error.message === texts.stateUsage) console.error(texts.stateUsage)
  else printError(error.message)
  process.exitCode = 1
})
