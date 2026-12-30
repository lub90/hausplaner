import { execFileSync } from 'node:child_process'
import { appendFileSync, chmodSync, cpSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'vitest'
import { testHouse, testPlot } from '../kern/testhouse.ts'
import { ProjectStore } from './load.ts'
import { States } from './states.ts'

const CONFIG = `[user]
	name = Test
	email = test@example.invalid
	useConfigOnly = true
[commit]
	gpgsign = false
[tag]
	gpgsign = false
[core]
	autocrlf = false
`

export const house = (name: string) => ({ ...testHouse(), name })

const remove = (folder: string) => rmSync(folder, { recursive: true, force: true, maxRetries: 5 })

/** An empty repository, made once per test file and copied from then on, because git starts slowly. */
function createTemplate() {
  const template = mkdtempSync(join(tmpdir(), 'haus vorlage '))
  execFileSync('git', ['init', '-q', '--template=', template])
  appendFileSync(join(template, '.git/config'), CONFIG)
  // Files that are never saved in these tests.
  mkdirSync(join(template, '.git/info'), { recursive: true })
  writeFileSync(join(template, '.git/info/exclude'), '/projekt.json\n/grundstueck.json\n')
  return template
}

export class TestProject {
  readonly base = realpathSync(mkdtempSync(join(tmpdir(), 'haus stand ')))
  readonly root = join(this.base, 'mein projekt')
  readonly #template: string

  constructor(template: string) {
    this.#template = template
    mkdirSync(this.root)
    this.write('projekt.json', { format: 1, name: 'Test', vertraulich: false, grundstueck: 'grundstueck.json' })
    this.write('grundstueck.json', testPlot())
    this.addVariant('a', 'eins')
    this.initGit()
  }
  write(file: string, content: unknown) {
    writeFileSync(join(this.root, file), typeof content === 'string' ? content : JSON.stringify(content))
  }
  read(file: string) {
    return readFileSync(join(this.root, file), 'utf8')
  }
  run(...args: string[]) {
    return execFileSync('git', ['-C', this.root, ...args], { encoding: 'utf8' }).trim()
  }
  commits() {
    return Number(this.run('rev-list', '--count', 'HEAD'))
  }
  addVariant(id: string, name = id) {
    mkdirSync(join(this.root, 'varianten', id), { recursive: true })
    this.write(`varianten/${id}/haus.json`, house(name))
  }
  initGit(folder = this.root) {
    cpSync(join(this.#template, '.git'), join(folder, '.git'), { recursive: true })
  }
  addHook(name: string, script: string) {
    mkdirSync(join(this.root, '.git/hooks'), { recursive: true })
    writeFileSync(join(this.root, '.git/hooks', name), `#!/bin/sh\n${script}\n`)
    chmodSync(join(this.root, '.git/hooks', name), 0o755)
  }
  /** Damages the repository: git cannot read this file of a state any more, unless the current state has it too and saves it again. */
  removeObject(revision: string) {
    const file = join(this.root, this.objectFile(revision))
    chmodSync(file, 0o666)
    rmSync(file)
  }
  /** Where git keeps this file of a state, seen from the project's folder. */
  objectFile(revision: string) {
    const hash = this.run('rev-parse', revision)
    return `.git/objects/${hash.slice(0, 2)}/${hash.slice(2)}`
  }
  async open() {
    const store = new ProjectStore(this.root)
    await store.reload()
    return new States(store)
  }
  /** Two saved states of variant a: "eins" with alt.md, then "zwei" with neu.md. */
  async twoStates() {
    const states = await this.open()
    this.write('varianten/a/alt.md', 'nur im ersten')
    const first = await states.save('a', 'eins')
    rmSync(join(this.root, 'varianten/a/alt.md'))
    this.write('varianten/a/haus.json', house('zwei'))
    this.write('varianten/a/neu.md', 'nur im zweiten')
    await states.save('a')
    return { states, first: first.commit }
  }
}

/** Every test gets its own project, so tests can run side by side. */
export const it = test
  .extend('template', { scope: 'file' }, async ({}, { onCleanup }) => {
    const template = createTemplate()
    onCleanup(() => remove(template))
    return template
  })
  .extend('kit', async ({ template }, { onCleanup }) => {
    const kit = new TestProject(template)
    onCleanup(() => remove(kit.base))
    return kit
  })
