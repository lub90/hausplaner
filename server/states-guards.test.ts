import { chmodSync, existsSync, mkdirSync, renameSync, rmSync, symlinkSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect } from 'vitest'
import { house, it } from './testproject.ts'
import { texts } from './texts.ts'

describe.concurrent('repositories in an unusual state', () => {
  it('refuses when git ignores the house, instead of reporting a success', async ({ kit }) => {
    kit.write('.gitignore', 'haus.json\n')
    kit.write('varianten/a/notiz.md', 'x')
    await expect((await kit.open()).save('a', 'x')).rejects.toThrow(/ignoriert/)
    expect(kit.run('ls-files')).toBe('')
  })

  it.for(['--assume-unchanged', '--skip-worktree'])('refuses while git was told to overlook a file (%s), because its changes would get lost', async (flag, { kit }) => {
    const { states, first } = await kit.twoStates()
    kit.run('update-index', flag, 'varianten/a/neu.md')
    kit.write('varianten/a/neu.md', 'wichtig')
    // Plain git sees nothing, so the check below means something.
    expect(kit.run('status', '--porcelain')).toBe('')
    expect((await states.list('a')).unsaved).toBe(true)
    expect(await states.current('a')).toBeNull()
    for (const write of [() => states.save('a', 'x'), () => states.restore('a', first)]) await expect(write()).rejects.toThrow(`git update-index ${flag.replace('--', '--no-')} "varianten/a/neu.md"`)
    expect(kit.read('varianten/a/neu.md')).toBe('wichtig')
    expect(kit.run('tag')).toBe('stand/eins')
    kit.run('update-index', flag.replace('--', '--no-'), 'varianten/a/neu.md')
    expect(await states.restore('a', first)).toEqual({ changed: true, backup: expect.any(String) })
  })

  it('offers no command to copy when a shell would read more than a name in it', async ({ kit }) => {
    const states = await kit.open()
    kit.write('varianten/a/$(x).md', 'eins')
    await states.save('a')
    kit.run('update-index', '--skip-worktree', 'varianten/a/$(x).md')
    const message = await states.save('a').catch((error: Error) => error.message)
    expect(message).toContain('varianten/a/$(x).md')
    expect(message).toContain('--no-skip-worktree')
    expect(message).not.toContain('"')
  })

  it('knows which names are safe to copy', () => {
    for (const odd of ['`x`', '%x%', 'a;b', 'a&b', 'a"b', 'a\nb', "a'b", 'a|b', 'a!b', 'a\\b']) expect(texts.overlooked(odd, '--x'), odd).not.toContain('update-index --x')
    expect(texts.overlooked('varianten/a/Küche nach Süden.md', '--x')).toContain('git update-index --x "varianten/a/Küche nach Süden.md"')
  })

  it('does not let a setting make git overlook what it has just saved', async ({ kit }) => {
    kit.run('config', 'core.ignoreStat', 'true')
    const { states, first } = await kit.twoStates()
    expect(await states.restore('a', first)).toEqual({ changed: true, backup: null })
  })

  it('does not mind an overlooked file of another variant', async ({ kit }) => {
    kit.addVariant('b')
    const states = await kit.open()
    await states.save('b')
    kit.run('update-index', '--skip-worktree', 'varianten/b/haus.json')
    expect((await states.save('a')).created).toBe(true)
  })

  it.for(['', 'unter/'])('refuses a repository inside the variant (%j)', async (folder, { kit }) => {
    mkdirSync(join(kit.root, 'varianten/a', folder), { recursive: true })
    kit.initGit(join(kit.root, 'varianten/a', folder))
    await expect((await kit.open()).save('a')).rejects.toThrow(/eigenes git-Repository/)
    expect(kit.run('ls-files')).toBe('')
  })

  it('restores nothing over a nested repository, a link or a house git ignores', async ({ kit }) => {
    const { states, first } = await kit.twoStates()
    const folder = join(kit.root, 'varianten/a/plaene')
    mkdirSync(folder)
    kit.initGit(folder)
    await expect(states.restore('a', first)).rejects.toThrow(/eigenes git-Repository/)
    rmSync(folder, { recursive: true, force: true, maxRetries: 5 })
    mkdirSync(join(kit.base, 'woanders'))
    symlinkSync(join(kit.base, 'woanders'), folder, 'junction')
    await expect(states.restore('a', first)).rejects.toThrow(/Verknüpfung/)
    rmSync(folder, { recursive: true, force: true })
    kit.run('rm', '-q', '--cached', 'varianten/a/haus.json')
    kit.run('commit', '-qm', 'ohne Haus')
    kit.write('.gitignore', 'haus.json\n')
    await expect(states.restore('a', first)).rejects.toThrow(/ignoriert haus\.json/)
    expect(JSON.parse(kit.read('varianten/a/haus.json')).name).toBe('zwei')
  })

  it('leaves an unfinished merge alone', async ({ kit }) => {
    const { states, first } = await kit.twoStates()
    const branch = kit.run('symbolic-ref', '--short', 'HEAD')
    kit.run('switch', '-qc', 'anders')
    kit.write('varianten/a/haus.json', house('drei'))
    kit.run('commit', '-qam', 'drei')
    kit.run('switch', '-q', branch)
    kit.write('varianten/a/haus.json', house('vier'))
    kit.run('commit', '-qam', 'vier')
    expect(() => kit.run('merge', 'anders')).toThrow()
    kit.write('varianten/a/haus.json', house('gelöst'))
    for (const write of [() => states.save('a'), () => states.restore('a', first)]) {
      await expect(write()).rejects.toThrow(/Zusammenführung/)
      expect(kit.run('status', '--porcelain')).toBe('UU varianten/a/haus.json')
    }
    kit.run('add', '.')
    await expect(states.save('a')).rejects.toThrow(/Zusammenführung/)
  })

  it('leaves conflicts alone that belong to no merge, and other unfinished work', async ({ kit }) => {
    const { states, first } = await kit.twoStates()
    kit.write('varianten/a/haus.json', house('drei'))
    kit.run('stash')
    kit.write('varianten/a/haus.json', house('vier'))
    kit.run('commit', '-qam', 'vier')
    expect(() => kit.run('stash', 'pop')).toThrow()
    kit.write('varianten/a/haus.json', house('gelöst'))
    await expect(states.save('a')).rejects.toThrow(/Zusammenführung/)
    kit.run('add', '.')
    for (const mark of ['CHERRY_PICK_HEAD', 'REVERT_HEAD']) {
      kit.write(`.git/${mark}`, `${first}\n`)
      await expect(states.save('a'), mark).rejects.toThrow(/Zusammenführung/)
      rmSync(join(kit.root, '.git', mark))
    }
    expect((await states.save('a')).created).toBe(true)
  })

  it('does not start the program a project names as its file monitor', async ({ kit }) => {
    const { states } = await kit.twoStates()
    kit.run('config', 'core.fsmonitor', 'touch gestartet #')
    await states.list('a')
    expect(existsSync(join(kit.root, 'gestartet'))).toBe(false)
    // Plain git does start it, so the check above means something.
    kit.run('status')
    expect(existsSync(join(kit.root, 'gestartet'))).toBe(true)
  })

  it('neither starts a program for signatures nor takes its words for a state', async ({ kit }) => {
    const { states } = await kit.twoStates()
    kit.write('pruefer.sh', '#!/bin/sh\ntouch gestartet\necho "gpg: Signature made" >&2\nexit 1\n')
    chmodSync(join(kit.root, 'pruefer.sh'), 0o755)
    kit.run('config', 'gpg.program', join(kit.root, 'pruefer.sh').replaceAll('\\', '/'))
    kit.run('config', 'log.showSignature', 'true')
    const signed = kit.run('cat-file', 'commit', 'HEAD').replace('\n\n', '\ngpgsig -----BEGIN PGP SIGNATURE-----\n \n x\n -----END PGP SIGNATURE-----\n\n')
    kit.write('commit.txt', `${signed}\n`)
    kit.run('update-ref', 'HEAD', kit.run('hash-object', '-t', 'commit', '-w', 'commit.txt'))
    const { states: list } = await states.list('a')
    expect(list.map((s) => s.commit)).toEqual(kit.run('rev-list', 'HEAD').split('\n'))
    expect((await states.save('a', 'signiert')).commit).toBe(kit.run('rev-parse', 'HEAD'))
    expect(existsSync(join(kit.root, 'gestartet'))).toBe(false)
    // Plain git does start it, so the check above means something.
    kit.run('log', '-1')
    expect(existsSync(join(kit.root, 'gestartet'))).toBe(true)
  })

  it('does not reach for the network when a project lacks a state', async ({ kit }) => {
    const { states } = await kit.twoStates()
    const settings = { 'core.repositoryformatversion': '1', 'extensions.partialClone': 'origin', 'remote.origin.url': 'ssh://x.invalid/r', 'remote.origin.promisor': 'true', 'core.sshCommand': 'touch gestartet #' }
    for (const [key, value] of Object.entries(settings)) kit.run('config', key, value)
    await expect(states.house('a', '1'.repeat(40))).rejects.toThrow(/nicht bekannt/)
    expect(existsSync(join(kit.root, 'gestartet'))).toBe(false)
    // Plain git does try, so the check above means something.
    expect(() => kit.run('cat-file', '-e', '1'.repeat(40))).toThrow()
    expect(existsSync(join(kit.root, 'gestartet'))).toBe(true)
  })

  it('refuses a house that is only a link, because git would save the link alone', async ({ kit, skip }) => {
    rmSync(join(kit.root, 'varianten/a/haus.json'))
    kit.write('echt.json', house('echt'))
    try {
      symlinkSync(join(kit.root, 'echt.json'), join(kit.root, 'varianten/a/haus.json'))
    } catch {
      skip('links need extra rights on this computer')
    }
    await expect((await kit.open()).save('a')).rejects.toThrow(/Verknüpfung/)
  })

  it('refuses a linked folder inside the variant', async ({ kit }) => {
    mkdirSync(join(kit.base, 'woanders'))
    // A junction needs no extra rights on Windows; elsewhere it is a normal link.
    symlinkSync(join(kit.base, 'woanders'), join(kit.root, 'varianten/a/plaene'), 'junction')
    await expect((await kit.open()).save('a')).rejects.toThrow(/Verknüpfung/)
  })

  it('refuses while no branch is checked out, because the state would get lost', async ({ kit }) => {
    const { states, first } = await kit.twoStates()
    kit.run('switch', '-q', '--detach')
    kit.write('varianten/a/haus.json', house('drei'))
    for (const write of [() => states.save('a'), () => states.restore('a', first)]) await expect(write()).rejects.toThrow(/Branch/)
    expect(JSON.parse(kit.read('varianten/a/haus.json')).name).toBe('drei')
  })

  it.skipIf(process.platform === 'linux')('explains a folder that git knows in another spelling', async ({ kit }) => {
    await (await kit.open()).save('a')
    renameSync(join(kit.root, 'varianten/a'), join(kit.root, 'varianten/A'))
    kit.write('varianten/A/haus.json', house('zwei'))
    await expect((await kit.open()).save('A', 'x')).rejects.toThrow(/Schreibweise/)
  })
})
