import { chmodSync, existsSync, mkdirSync, rmSync } from 'node:fs'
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

  it('sees through other case and through folders that stand where a file was', async ({ kit }) => {
    const { states, first } = await kit.twoStates()
    kit.write('.gitignore', 'ALT.md\n')
    kit.write('varianten/a/ALT.md', 'eigene Notiz')
    await expect(states.restore('a', first)).rejects.toThrow(/ALT\.md/)
    rmSync(join(kit.root, 'varianten/a/ALT.md'))
    kit.write('.gitignore', '*.tmp\n')
    mkdirSync(join(kit.root, 'varianten/a/alt.md'))
    kit.write('varianten/a/alt.md/x.tmp', 'eigene Notiz')
    await expect(states.restore('a', first)).rejects.toThrow(/x\.tmp/)
    expect(kit.read('varianten/a/alt.md/x.tmp')).toBe('eigene Notiz')
  })

  it('stops before a folder of the old state replaces a file git ignores', async ({ kit }) => {
    const states = await kit.open()
    mkdirSync(join(kit.root, 'varianten/a/plaene'))
    kit.write('varianten/a/plaene/x.md', 'alt')
    const { commit } = await states.save('a')
    rmSync(join(kit.root, 'varianten/a/plaene'), { recursive: true })
    await states.save('a')
    kit.write('.gitignore', 'plaene\n')
    kit.write('varianten/a/plaene', 'eigene Notiz')
    await expect(states.restore('a', commit)).rejects.toThrow(/plaene/)
    expect(kit.read('varianten/a/plaene')).toBe('eigene Notiz')
  })

  it('names a state without a name by its short hash', async ({ kit }) => {
    const states = await kit.open()
    const { commit } = await states.save('a')
    kit.write('varianten/a/haus.json', house('zwei'))
    await states.save('a')
    await states.restore('a', commit)
    expect((await states.list('a')).states[0]!.message).toContain(`„${commit.slice(0, 8)}“`)
  })

  it('saves and restores in the folder the project names for its variants', async ({ kit }) => {
    kit.write('projekt.json', { format: 1, name: 'Test', vertraulich: false, grundstueck: 'grundstueck.json', varianten: 'entwuerfe' })
    mkdirSync(join(kit.root, 'entwuerfe/a'), { recursive: true })
    kit.write('entwuerfe/a/haus.json', house('hier'))
    const states = await kit.open()
    const { commit } = await states.save('a')
    kit.write('entwuerfe/a/haus.json', house('neu'))
    await states.restore('a', commit)
    expect(JSON.parse(kit.read('entwuerfe/a/haus.json')).name).toBe('hier')
    expect(kit.run('ls-files')).toBe('entwuerfe/a/haus.json')
  })

  it('brings back a house whose file was deleted', async ({ kit }) => {
    const states = await kit.open()
    const { commit } = await states.save('a')
    rmSync(join(kit.root, 'varianten/a/haus.json'))
    expect(await states.restore('a', commit)).toEqual({ changed: true, backup: expect.any(String) })
    expect(JSON.parse(kit.read('varianten/a/haus.json')).name).toBe('eins')
  })

  it('returns to the state before when a hook refuses the commit, and names the backup', async ({ kit }) => {
    const { states, first } = await kit.twoStates()
    kit.write('varianten/a/haus.json', house('drei'))
    mkdirSync(join(kit.root, '.git/hooks'), { recursive: true })
    // Lets the backup pass and refuses what follows.
    kit.write('.git/hooks/commit-msg', '#!/bin/sh\ngrep -q Sicherung "$1"\n')
    chmodSync(join(kit.root, '.git/hooks/commit-msg'), 0o755)
    const count = kit.commits()
    await expect(states.restore('a', first)).rejects.toThrow(/wie vorher[^]*Sicherung/)
    expect(kit.commits()).toBe(count + 1)
    expect(kit.run('status', '--porcelain')).toBe('')
    expect(JSON.parse(kit.read('varianten/a/haus.json')).name).toBe('drei')
  })

  it('stops when a file changes after the backup', async ({ kit }) => {
    const { states, first } = await kit.twoStates()
    kit.write('varianten/a/haus.json', house('drei'))
    kit.addHook('post-commit', 'echo spaet > varianten/a/spaet.md')
    await expect(states.restore('a', first)).rejects.toThrow(/gerade geändert/)
    expect(kit.read('varianten/a/spaet.md')).toBe('spaet\n')
    expect(JSON.parse(kit.read('varianten/a/haus.json')).name).toBe('drei')
  })

  it('returns to the state before when git cannot bring back every file', async ({ kit }) => {
    const { states, first } = await kit.twoStates()
    kit.write('varianten/a/haus.json', house('drei'))
    kit.removeObject(`${first}:varianten/a/alt.md`)
    await expect(states.restore('a', first)).rejects.toThrow(/wie vorher/)
    expect(JSON.parse(kit.read('varianten/a/haus.json')).name).toBe('drei')
    expect(kit.run('status', '--porcelain')).toBe('')
  })

  it('says that files are mixed when the way back fails too, and names the backup', async ({ kit }) => {
    const { states, first } = await kit.twoStates()
    const current = kit.run('rev-parse', 'HEAD')
    // The way back needs this file of the current state. It gets lost only now: while saving the backup, git may write it again.
    kit.addHook('pre-commit', `rm -f "${kit.objectFile('HEAD:varianten/a/neu.md')}"\nexit 1`)
    await expect(states.restore('a', first)).rejects.toThrow(new RegExp(`gemischt.*${current.slice(0, 8)}|${current.slice(0, 8)}.*gemischt`, 's'))
  })

  it('tells about the backup even when the folder already equals the old state', async ({ kit }) => {
    const { states, first } = await kit.twoStates()
    kit.write('varianten/a/haus.json', house('eins'))
    kit.write('varianten/a/alt.md', 'nur im ersten')
    rmSync(join(kit.root, 'varianten/a/neu.md'))
    expect(await states.restore('a', first)).toEqual({ changed: false, backup: kit.run('rev-parse', 'HEAD') })
  })

  it('does not start without a git user, so nothing is half done', async ({ kit }) => {
    const { states, first } = await kit.twoStates()
    kit.write('varianten/a/haus.json', house('drei'))
    kit.run('config', 'user.name', '')
    await expect(states.restore('a', first)).rejects.toThrow(/kennt deinen Namen/)
    expect(kit.run('diff', '--cached', '--name-only')).toBe('')
    expect(JSON.parse(kit.read('varianten/a/haus.json')).name).toBe('drei')
  })

  it('says that a well-formed but unknown state is unknown, and refuses very large old files', async ({ kit }) => {
    const { states } = await kit.twoStates()
    await expect(states.house('a', '0'.repeat(40))).rejects.toThrow(/ist nicht bekannt/)
    const text = JSON.stringify(house('voll'))
    kit.write('varianten/a/haus.json', text.padEnd(5 * 1024 * 1024))
    kit.run('commit', '-qam', 'gerade noch')
    expect((await states.house('a', kit.run('rev-parse', 'HEAD'))).name).toBe('voll')
    kit.write('varianten/a/haus.json', text.padEnd(5 * 1024 * 1024 + 1))
    kit.run('commit', '-qam', 'riesig')
    await expect(states.house('a', kit.run('rev-parse', 'HEAD'))).rejects.toThrow(/zu groß/)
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
    expect(await states.find('a', first.slice(0, 7))).toBe(first)
    for (const unknown of ['fehlt', first.slice(0, 6)]) await expect(states.find('a', unknown)).rejects.toThrow(unknown)
  })

  it('runs simultaneous writes one after another', async ({ kit }) => {
    const { states, first } = await kit.twoStates()
    await Promise.all([states.restore('a', first), states.save('a', 'danach')])
    expect(kit.run('status', '--porcelain')).toBe('')
    expect(await states.find('a', 'danach')).toBe(kit.run('rev-parse', 'HEAD'))
  })
})
