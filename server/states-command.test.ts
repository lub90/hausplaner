import { execFile } from 'node:child_process'
import { existsSync, mkdirSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, vi } from 'vitest'
import { environment, git } from './git.ts'
import { house, it, type TestProject } from './testproject.ts'

describe.concurrent('without an own repository', () => {
  it('gives a clear message', async ({ kit }) => {
    rmSync(join(kit.root, '.git'), { recursive: true, force: true })
    const states = await kit.open()
    for (const call of [states.list('a'), states.save('a')]) await expect(call).rejects.toThrow(/git-Repository/)
  })
  it('never commits into a repository around the project', async ({ kit }) => {
    rmSync(join(kit.root, '.git'), { recursive: true, force: true })
    kit.initGit(kit.base)
    await expect((await kit.open()).save('a', 'x')).rejects.toThrow(/git-Repository/)
    expect(kit.run('status', '--porcelain')).toMatch(/^\?\?/)
    expect(kit.run('tag')).toBe('')
  })
})

it('cannot push or set up a remote', async ({ kit }) => {
  for (const command of ['push', 'remote', 'fetch', 'config', 'reset', 'show', 'check-ref-format']) {
    await expect(git(kit.root, command as 'log', [])).rejects.toThrow(/nicht vorgesehen/)
  }
})

it('passes on nothing that points to another repository', ({ onTestFinished }) => {
  const names = ['GIT_DIR', 'GIT_WORK_TREE', 'GIT_INDEX_FILE', 'GIT_PREFIX', 'GIT_COMMON_DIR', 'GIT_OBJECT_DIRECTORY', 'GIT_NAMESPACE']
  onTestFinished(() => void vi.unstubAllEnvs())
  for (const name of names) vi.stubEnv(name, 'x')
  vi.stubEnv('ANDERES', 'x')
  expect(Object.keys(environment()).filter((key) => names.includes(key))).toEqual([])
  expect(environment()).toMatchObject({ ANDERES: 'x' })
})

describe.concurrent('command', () => {
  const stand = (kit: TestProject, ...args: string[]) => standWith(kit, {}, ...args)
  const standWith = (kit: TestProject, env: Record<string, string>, ...args: string[]) => {
    const command = [join(import.meta.dirname, 'state-command.ts'), '--projekt', kit.root, ...args]
    return new Promise<{ status: number; output: string }>((done) => {
      execFile(process.execPath, command, { env: { ...process.env, ...env } }, (error, stdout, stderr) => done({ status: Number(error?.code ?? 0), output: stdout + stderr }))
    })
  }
  it('saves, lists and restores', async ({ kit }) => {
    expect(await stand(kit, 'speichern', '--name', 'Erster')).toMatchObject({ status: 0, output: expect.stringContaining('Erster') })
    kit.write('varianten/a/haus.json', house('zwei'))
    expect((await stand(kit, 'liste')).output).toMatch(/Erster[^]*nicht gespeichert/)
    const { status, output } = await stand(kit, 'wiederherstellen', '--variante', 'a', '--stand', 'Erster')
    expect(output).toMatch(/Sicherung/)
    expect(status).toBe(0)
    expect(JSON.parse(kit.read('varianten/a/haus.json')).name).toBe('eins')
  })
  it('finds a state by the name as it was spoken, with spaces and umlauts, and says when it is there already', async ({ kit }) => {
    expect((await stand(kit, 'speichern', '--name', 'Küche nach Süden')).status).toBe(0)
    kit.write('varianten/a/haus.json', house('zwei'))
    await (await kit.open()).save('a')
    const restore = () => stand(kit, 'wiederherstellen', '--stand', 'Küche nach Süden')
    expect(await restore()).toMatchObject({ status: 0, output: expect.stringMatching(/ist wiederhergestellt/) })
    expect(JSON.parse(kit.read('varianten/a/haus.json')).name).toBe('eins')
    expect((await restore()).output).toMatch(/schon der aktuelle/)
  })
  it('works in the project even when started from a hook of another repository', async ({ kit }) => {
    const other = join(kit.base, 'anderes')
    mkdirSync(other)
    kit.initGit(other)
    const place = join(other, '.git')
    const env = {
      GIT_DIR: place, GIT_WORK_TREE: other, GIT_INDEX_FILE: join(place, 'index'), GIT_PREFIX: 'x/', GIT_COMMON_DIR: place, GIT_OBJECT_DIRECTORY: join(place, 'objects'), GIT_NAMESPACE: 'x',
    }
    expect((await standWith(kit, env, 'speichern', '--name', 'x')).output).toMatch(/gespeichert/)
    expect(kit.run('tag')).toBe('stand/x')
    expect(existsSync(join(place, 'index'))).toBe(false)
    expect(kit.run('cat-file', '-t', 'stand/x')).toBe('tag')
  })
  it('says that git is missing', async ({ kit }) => {
    expect(await standWith(kit, { PATH: '', Path: '' }, 'liste')).toMatchObject({ status: 1, output: expect.stringMatching(/git ist nicht installiert/) })
  })
  it('names a broken project file', async ({ kit }) => {
    kit.write('projekt.json', '{')
    expect((await stand(kit, 'liste')).output).toMatch(/projekt\.json/)
  })
  it('explains its tasks over several lines', async ({ kit }) => {
    const { status, output } = await stand(kit)
    expect(status).toBe(1)
    expect(output.trim().split('\n').length).toBeGreaterThan(2)
    expect(output).toMatch(/speichern[^]*wiederherstellen/)
  })
  it.for<[string[], RegExp]>([
    [[], /Aufruf/], [['löschen'], /Aufruf/], [['wiederherstellen'], /Aufruf/], [['liste', 'mehr'], /Aufruf/], [['liste', '--foo'], /Aufruf/], [['liste', '--variante', 'x'], /„x“ gibt es nicht/],
  ])('refuses %j', async ([args, message], { kit }) => {
    expect(await stand(kit, ...args)).toEqual({ status: 1, output: expect.stringMatching(message) })
  })
  it('says that there is no variant yet', async ({ kit }) => {
    rmSync(join(kit.root, 'varianten'), { recursive: true })
    expect(await stand(kit, 'liste')).toEqual({ status: 1, output: expect.stringMatching(/Noch keine Variante/) })
  })
})
