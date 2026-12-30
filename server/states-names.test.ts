import { existsSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect } from 'vitest'
import { house, it } from './testproject.ts'

describe.concurrent('names', () => {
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

  it.for(['', '-x', '../x', 'a..b', 'a/b', 'x.lock', 'x.', 'a~1', 'a\nb', 'x'.repeat(61), 'nul', 'CON', 'aux.txt', 'com1'])('refuses the name %j', async (name, { kit }) => {
    await expect((await kit.open()).save('a', name)).rejects.toThrow(/Name/)
    expect(existsSync(join(kit.root, '.git/refs/tags/stand'))).toBe(false)
  })

  it.for([['Größer', 'Größer'], ['v1.2_b', 'v1.2_b'], ['x'.repeat(60), 'x'.repeat(60)], ['Gro\u0308\u00dfer', 'Größer'], ['Konsole', 'Konsole']])('accepts the name %j', async ([name, tag], { kit }) => {
    const states = await kit.open()
    expect((await states.save('a', name)).name).toBe(tag)
    expect((await states.list('a')).states[0]!.names).toEqual([tag])
    await expect(states.save('a', tag)).rejects.toThrow(/gibt es schon/)
  })

  it('refuses a name that would need a folder where a name is, before committing', async ({ kit }) => {
    kit.run('commit', '-qm', 'leer', '--allow-empty')
    kit.run('tag', 'stand/x/y')
    await expect((await kit.open()).save('a', 'x')).rejects.toThrow(/gibt es schon/)
    expect(kit.commits()).toBe(1)
  })

  it('names the variant that already uses a name', async ({ kit }) => {
    kit.addVariant('b')
    const states = await kit.open()
    await states.save('a', 'Fertig')
    await expect(states.save('b', 'Fertig')).rejects.toThrow(/„a“/)
  })
})
