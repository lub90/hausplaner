import { existsSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect } from 'vitest'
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

  it('shows a name only at the variant it was given for, a tag set by hand at all', async ({ kit }) => {
    kit.addVariant('b')
    const states = await kit.open()
    await states.save('a')
    await states.save('b', 'nur b')
    kit.run('tag', 'stand/von-hand')
    expect((await states.list('a')).states[0]!.names).toEqual(['von-hand'])
    expect((await states.list('b')).states[0]!.names.sort()).toEqual(['nur-b', 'von-hand'])
  })

  it('refuses a name that exists, also in other case, and leaves no commit behind', async ({ kit }) => {
    const states = await kit.open()
    await states.save('a', 'Fertig')
    kit.write('varianten/a/haus.json', house('zwei'))
    await expect(states.save('a', 'fertig')).rejects.toThrow(/gibt es schon/)
    expect(kit.commits()).toBe(1)
  })

  it.for(['', '-x', '../x', 'a..b', 'a/b', 'x.lock', 'x.', 'a~1', 'a\nb', 'x'.repeat(61)])('refuses the name %j', async (name, { kit }) => {
    await expect((await kit.open()).save('a', name)).rejects.toThrow(/Name/)
    expect(existsSync(join(kit.root, '.git/refs/tags/stand'))).toBe(false)
  })

  it('refuses a house that is not valid now', async ({ kit }) => {
    const states = await kit.open()
    kit.write('varianten/a/haus.json', '{')
    await expect(states.save('a')).rejects.toThrow(/ungültig/)
  })

  it('refuses an unknown variant', async ({ kit }) => {
    for (const id of ['x', '..', '../..', '']) await expect((await kit.open()).save(id)).rejects.toThrow(/gibt es nicht/)
  })

  it('says what to do when git knows no user name', async ({ kit }) => {
    kit.run('config', 'user.name', '')
    await expect((await kit.open()).save('a')).rejects.toThrow(/user\.name/)
  })
})
