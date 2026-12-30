import { existsSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect } from 'vitest'
import { house, it } from './testproject.ts'

describe.concurrent('viewing and restoring', () => {
  it('reads an old house without changing the folder', async ({ kit }) => {
    const { states, first } = await kit.twoStates()
    expect((await states.house('a', first)).name).toBe('eins')
    expect(kit.run('status', '--porcelain')).toBe('')
    expect(JSON.parse(kit.read('varianten/a/haus.json')).name).toBe('zwei')
  })

  it.for(['HEAD', '--help', 'HEAD:projekt.json', '', 'abc'])('refuses %j as a state', async (commit, { kit }) => {
    const { states } = await kit.twoStates()
    await expect(states.house('a', commit)).rejects.toThrow(/Stand/)
    await expect(states.restore('a', commit)).rejects.toThrow(/Stand/)
  })

  it('refuses a state in which the variant does not exist or is not valid', async ({ kit }) => {
    kit.write('leer.txt', '')
    kit.run('add', 'leer.txt')
    kit.run('commit', '-qm', 'ohne Variante')
    const without = kit.run('rev-parse', 'HEAD')
    kit.write('varianten/a/haus.json', '{')
    kit.run('add', '.')
    kit.run('commit', '-qm', 'kaputt')
    const broken = kit.run('rev-parse', 'HEAD')
    kit.write('varianten/a/haus.json', house('eins'))
    const states = await kit.open()
    await expect(states.house('a', without)).rejects.toThrow(/gibt es die Variante/)
    await expect(states.house('a', broken)).rejects.toThrow(/nicht mehr gültig/)
    await expect(states.restore('a', broken)).rejects.toThrow(/nicht mehr gültig/)
    expect(JSON.parse(kit.read('varianten/a/haus.json')).name).toBe('eins')
  })

  it('restores as a new commit and keeps the history', async ({ kit }) => {
    const { states, first } = await kit.twoStates()
    const history = kit.run('rev-list', 'HEAD')
    const result = await states.restore('a', first)
    expect(result).toEqual({ changed: true, backup: null })
    expect(JSON.parse(kit.read('varianten/a/haus.json')).name).toBe('eins')
    expect(existsSync(join(kit.root, 'varianten/a/alt.md'))).toBe(true)
    expect(existsSync(join(kit.root, 'varianten/a/neu.md'))).toBe(false)
    expect(kit.run('rev-list', 'HEAD~1')).toBe(history)
    expect(kit.run('status', '--porcelain')).toBe('')
    expect((await states.list('a')).states[0]!.message).toContain('„eins“')
  })

  it('keeps unsaved changes, also broken and new files, in a backup state first', async ({ kit }) => {
    const { states, first } = await kit.twoStates()
    kit.write('varianten/a/haus.json', '{ halb')
    kit.write('varianten/a/idee.md', 'wichtig')
    kit.write('fremd.txt', 'x')
    kit.run('add', 'fremd.txt')
    const { backup } = await states.restore('a', first)
    expect(kit.run('show', `${backup}:varianten/a/haus.json`)).toBe('{ halb')
    expect(kit.run('show', `${backup}:varianten/a/idee.md`)).toBe('wichtig')
    expect(kit.run('status', '--porcelain')).toBe('A  fremd.txt')
  })

  it('stops before overwriting a file git ignores', async ({ kit }) => {
    const { states, first } = await kit.twoStates()
    kit.write('.gitignore', 'alt.md\n')
    kit.write('varianten/a/alt.md', 'eigene Notiz')
    await expect(states.restore('a', first)).rejects.toThrow(/alt\.md/)
    expect(kit.read('varianten/a/alt.md')).toBe('eigene Notiz')
    expect(JSON.parse(kit.read('varianten/a/haus.json')).name).toBe('zwei')
  })

  it('changes nothing when the state is already there', async ({ kit }) => {
    const { states } = await kit.twoStates()
    const count = kit.commits()
    expect(await states.restore('a', kit.run('rev-parse', 'HEAD'))).toEqual({ changed: false, backup: null })
    expect(kit.commits()).toBe(count)
  })

  it('finds a state by name or short hash', async ({ kit }) => {
    const { states, first } = await kit.twoStates()
    expect(await states.find('a', 'Eins')).toBe(first)
    expect(await states.find('a', first.slice(0, 8))).toBe(first)
    await expect(states.find('a', 'fehlt')).rejects.toThrow(/fehlt/)
  })

  it('runs simultaneous writes one after another', async ({ kit }) => {
    const { states, first } = await kit.twoStates()
    await Promise.all([states.restore('a', first), states.save('a', 'danach')])
    expect(kit.run('status', '--porcelain')).toBe('')
    expect(await states.find('a', 'danach')).toBe(kit.run('rev-parse', 'HEAD'))
  })
})
