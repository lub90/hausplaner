import { statSync } from 'node:fs'
import { resolve } from 'node:path'
import { parseArgs } from 'node:util'
import { texts } from './texts.ts'

export interface Args {
  project: string
  port: number
}

/** Throws an Error with a German message when something is wrong. */
export function readArgs(argv: string[]): Args {
  const { values, tokens } = parseArgs({
    args: argv,
    options: { projekt: { type: 'string' }, port: { type: 'string', default: '4173' } },
    strict: false,
    tokens: true,
  })
  for (const token of tokens) {
    if (token.kind === 'positional') throw new Error(`${texts.unknownArgument(token.value)}\n${texts.usage}`)
    if (token.kind === 'option' && token.name !== 'projekt' && token.name !== 'port') {
      throw new Error(`${texts.unknownArgument(token.rawName)}\n${texts.usage}`)
    }
  }
  if (typeof values.projekt !== 'string' || !values.projekt) throw new Error(texts.usage)
  const port = Number(values.port)
  if (!Number.isInteger(port) || port < 0 || port > 65535) throw new Error(texts.invalidPort(String(values.port)))
  return { project: projectFolder(values.projekt), port }
}

export function projectFolder(path: string): string {
  const project = resolve(path)
  if (!statSync(project, { throwIfNoEntry: false })?.isDirectory()) throw new Error(texts.noFolder(project))
  return project
}
