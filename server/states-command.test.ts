import { execFile } from 'node:child_process'
import { rmSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect } from 'vitest'
import { git } from './git.ts'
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
  for (const command of ['push', 'remote', 'fetch', 'config', 'reset']) {
    await expect(git(kit.root, command as 'show', [])).rejects.toThrow(/nicht vorgesehen/)
  }
})

describe.concurrent('command', () => {
  const stand = (kit: TestProject, ...args: string[]) => {
    const command = [join(import.meta.dirname, 'state-command.ts'), '--projekt', kit.root, ...args]
    return new Promise<{ status: number; output: string }>((done) => {
      execFile(process.execPath, command, (error, stdout, stderr) => done({ status: Number(error?.code ?? 0), output: stdout + stderr }))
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
  it.for([[], ['löschen'], ['wiederherstellen'], ['liste', '--foo'], ['liste', '--variante', 'x']])('refuses %j', async (args, { kit }) => {
    expect((await stand(kit, ...args)).status).toBe(1)
  })
})
