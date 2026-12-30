import { execFileSync } from 'node:child_process'
import { chmodSync, existsSync, mkdirSync, renameSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect } from 'vitest'
import { git } from './git.ts'
import { house, it } from './testproject.ts'

describe.concurrent('repositories in an unusual state', () => {
  it('refuses when git ignores the house, instead of reporting a success', async ({ kit }) => {
    kit.write('.gitignore', 'haus.json\n')
    kit.write('varianten/a/notiz.md', 'x')
    await expect((await kit.open()).save('a', 'x')).rejects.toThrow(/ignoriert/)
    expect(kit.run('ls-files')).toBe('')
  })

  it.for(['', 'unter/'])('refuses a repository inside the variant (%j)', async (folder, { kit }) => {
    mkdirSync(join(kit.root, 'varianten/a', folder), { recursive: true })
    kit.initGit(join(kit.root, 'varianten/a', folder))
    await expect((await kit.open()).save('a')).rejects.toThrow(/eigenes git-Repository/)
    expect(kit.run('ls-files')).toBe('')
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

  it('does not start the program a project names for checking signatures', async ({ kit }) => {
    kit.run('commit', '-q', '--allow-empty', '-m', 'x')
    const signed = kit.run('cat-file', 'commit', 'HEAD').replace(/^committer .*$/m, '$&\ngpgsig -----BEGIN PGP SIGNATURE-----\n \n x\n -----END PGP SIGNATURE-----')
    const commit = execFileSync('git', ['-C', kit.root, 'hash-object', '-t', 'commit', '-w', '--stdin'], { input: `${signed}\n`, encoding: 'utf8' }).trim()
    kit.run('update-ref', 'HEAD', commit)
    const [program, mark] = [join(kit.base, 'gpg.sh'), join(kit.base, 'gestartet')]
    writeFileSync(program, `#!/bin/sh\ntouch '${mark.replaceAll('\\', '/')}'\n`)
    chmodSync(program, 0o755)
    kit.run('config', 'gpg.program', program.replaceAll('\\', '/'))
    kit.run('config', 'log.showSignature', 'true')
    await git(kit.root, 'log', [])
    expect(existsSync(mark)).toBe(false)
    // Plain git does start it, so the check above means something.
    kit.run('log')
    expect(existsSync(mark)).toBe(true)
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
    const { states } = await kit.twoStates()
    kit.run('switch', '-q', '--detach')
    kit.write('varianten/a/haus.json', house('drei'))
    await expect(states.save('a')).rejects.toThrow(/Branch/)
  })

  it.skipIf(process.platform === 'linux')('explains a folder that git knows in another spelling', async ({ kit }) => {
    await (await kit.open()).save('a')
    renameSync(join(kit.root, 'varianten/a'), join(kit.root, 'varianten/A'))
    kit.write('varianten/A/haus.json', house('zwei'))
    await expect((await kit.open()).save('A', 'x')).rejects.toThrow(/Schreibweise/)
  })
})
