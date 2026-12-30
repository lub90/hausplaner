import { execFileSync } from 'node:child_process'
import { mkdirSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect } from 'vitest'
import { git } from './git.ts'
import { house, it } from './testproject.ts'

describe.concurrent('saving', () => {
  it('saves and names a state, and lists it with name and date', async ({ kit }) => {
    const states = await kit.open()
    expect(await states.list('a')).toEqual({ states: [], unsaved: true })
    const saved = await states.save('a', 'Erster Entwurf')
    expect(saved).toMatchObject({ created: true, name: 'Erster-Entwurf' })
    const { states: list, unsaved } = await states.list('a')
    expect(unsaved).toBe(false)
    expect(list).toEqual([{ commit: saved.commit, date: expect.stringMatching(/^\d{4}-\d\d-\d\dT/), message: expect.stringContaining('a'), names: ['Erster-Entwurf'] }])
    expect(kit.run('tag')).toBe('stand/Erster-Entwurf')
  })

  it('commits only the files of the variant; staged and changed files of others stay as they are', async ({ kit }) => {
    kit.addVariant('b')
    kit.write('notizen.txt', 'alt')
    kit.run('add', '.')
    kit.run('commit', '-qm', 'Start')
    kit.write('varianten/b/haus.json', house('b neu'))
    kit.run('add', 'varianten/b')
    kit.write('notizen.txt', 'neu')
    kit.write('fremd.txt', 'x')
    kit.write('varianten/a/haus.json', house('zwei'))
    kit.write('varianten/a/notiz.md', 'neu')
    const before = kit.run('status', '--porcelain', '--', 'varianten/b', 'notizen.txt', 'fremd.txt')
    await (await kit.open()).save('a')
    expect(kit.run('show', '--name-only', '--format=').split('\n').sort()).toEqual(['varianten/a/haus.json', 'varianten/a/notiz.md'])
    expect(kit.run('status', '--porcelain')).toBe(before)
  })

  it('also saves a deleted file', async ({ kit }) => {
    kit.write('varianten/a/notiz.md', 'x')
    const states = await kit.open()
    await states.save('a')
    rmSync(join(kit.root, 'varianten/a/notiz.md'))
    await states.save('a')
    expect(kit.run('ls-files')).toBe('varianten/a/haus.json')
  })

  it.for(['mit leer', 'größer', '[ab]', '-x'])('takes the folder name "%s" literally', async (id, { kit }) => {
    kit.addVariant(id)
    kit.addVariant('b')
    const states = await kit.open()
    await states.save(id)
    expect(kit.run('-c', 'core.quotepath=false', 'ls-files')).toBe(`varianten/${id}/haus.json`)
    expect((await states.list(id)).states).toHaveLength(1)
  })

  it('creates no commit without changes, but still gives the name', async ({ kit }) => {
    const states = await kit.open()
    const first = await states.save('a')
    kit.write('notizen.txt', 'x')
    kit.run('add', 'notizen.txt')
    kit.run('commit', '-qm', 'Anderes')
    expect(await states.save('a', 'Fertig')).toEqual({ created: false, commit: first.commit, name: 'Fertig' })
    expect((await states.list('a')).states[0]!.names).toEqual(['Fertig'])
    expect(kit.commits()).toBe(2)
  })

  it('lists the newest 200 states and every named one', async ({ kit }) => {
    const branch = kit.run('symbolic-ref', '--short', 'HEAD')
    const commits = Array.from({ length: 203 }, (_, i) => {
      const text = JSON.stringify(house(`h${i}`))
      return `commit refs/heads/${branch}\ncommitter T <t@example.invalid> ${1_700_000_000 + i} +0000\ndata 1\nx\nM 644 inline varianten/a/haus.json\ndata ${Buffer.byteLength(text)}\n${text}\n`
    })
    execFileSync('git', ['-C', kit.root, 'fast-import', '--quiet'], { input: commits.join('') })
    kit.run('tag', 'stand/uralt', 'HEAD~202')
    // A named state on another branch, in the middle of the others by its date.
    const other = commits[0]!.replace(`refs/heads/${branch}`, 'refs/heads/seite').replace('1700000000', '1700000100')
    execFileSync('git', ['-C', kit.root, 'fast-import', '--quiet'], { input: other })
    kit.run('tag', 'stand/seite', 'seite')
    const { states } = await (await kit.open()).list('a')
    expect(states).toHaveLength(202)
    expect(states.at(-1)!.names).toEqual(['uralt'])
    expect(states[0]!.commit).toBe(kit.run('rev-parse', 'HEAD'))
    const dates = states.map((s) => Date.parse(s.date))
    expect(dates).toEqual(dates.toSorted((a, b) => b - a))
  })

  it('takes paths literally', async ({ kit }) => {
    kit.addVariant('[ab]')
    kit.addVariant('b')
    kit.run('add', '.')
    expect(await git(kit.root, 'ls-files', ['--', 'varianten/[ab]/haus.json'])).toBe('varianten/[ab]/haus.json\n')
  })

  it('refuses a house that is not valid now', async ({ kit }) => {
    const states = await kit.open()
    kit.write('varianten/a/haus.json', '{')
    await expect(states.save('a')).rejects.toThrow(/ungültig/)
    expect(kit.run('status', '--porcelain')).toMatch(/^\?\?/)
    expect(kit.run('tag')).toBe('')
  })

  it('tells that the state is saved when only its name fails', async ({ kit }) => {
    const states = await kit.open()
    mkdirSync(join(kit.root, '.git/refs/tags/stand'), { recursive: true })
    kit.write('.git/refs/tags/stand/Fertig.lock', '')
    await expect(states.save('a', 'Fertig')).rejects.toThrow(/gespeichert.*Name/s)
    expect(kit.commits()).toBe(1)
    expect((await states.list('a')).states).toMatchObject([{ names: [] }])
  })

  it('says that a variant is gone when its folder was deleted meanwhile', async ({ kit }) => {
    const states = await kit.open()
    rmSync(join(kit.root, 'varianten/a'), { recursive: true })
    await expect(states.list('a')).rejects.toThrow(/gibt es nicht/)
  })

  it('refuses an unknown variant', async ({ kit }) => {
    for (const id of ['x', '..', '../..', '']) await expect((await kit.open()).save(id)).rejects.toThrow(/gibt es nicht/)
  })

  it('says what to do when git knows no user name', async ({ kit }) => {
    kit.run('config', 'user.name', '')
    await expect((await kit.open()).save('a')).rejects.toThrow(/kennt deinen Namen/)
    expect(kit.run('status', '--porcelain')).toMatch(/^\?\?/)
  })
})
