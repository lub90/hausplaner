import { execFile } from 'node:child_process'
import { existsSync, readdirSync, symlinkSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect } from 'vitest'
import { it, type TestProject } from './testproject.ts'

// What happens before a browser starts. Taking real pictures belongs to e2e.

const PROGRAM = join(import.meta.dirname, '..')
const picture = (kit: TestProject, ...args: string[]) =>
  new Promise<{ status: number; output: string }>((done) => {
    // A browser that does not exist: a request that gets this far says so.
    const env = { ...process.env, HAUSPLANER_BROWSER: join(kit.base, 'fehlt') }
    execFile(process.execPath, [join(import.meta.dirname, 'picture-command.ts'), '--projekt', kit.root, ...args], { env }, (error, stdout, stderr) => done({ status: Number(error?.code ?? 0), output: stdout + stderr }))
  })
const refused = (text: string) => ({ status: 1, output: expect.stringContaining(text) })
const READY = refused('Weder Edge noch Chrome gefunden')

describe.concurrent('picture command', () => {
  it('accepts good views', async ({ kit }) => {
    expect(await picture(kit)).toEqual(READY)
    expect(await picture(kit, '--ansicht', 'bauteil=tuer&blick=10', '--ansicht', 'geschoss=eg&punkt=3,2', '--variante', 'a', '--warten', '0')).toEqual(READY)
  })

  it.for([
    [['--ansicht', 'aussen=oben'], '„aussen“ ist eines von'],
    [['--ansicht', 'aussen=sued', '--ansicht', 'bauteil=gibtsnicht'], 'Ansicht „bauteil=gibtsnicht“: Diese Stelle gibt es nicht'],
    [['--ansicht', 'aussen=sued&variante=a'], '--variante'],
    [Array.from({ length: 21 }, () => ['--ansicht', 'aussen=sued']).flat(), 'Höchstens 20'],
    [['--variante', 'x'], 'Die Variante „x“ gibt es nicht.'],
    [['--warten', '601'], '0 bis 600'],
    [['--warten', '-1'], 'Aufruf'],
    [['--warten', 'x'], '0 bis 600'],
    [['--wort'], 'Aufruf: npm run bild'],
  ] as const)('refuses %j', async ([args, message], { kit }) => {
    expect(await picture(kit, ...args)).toEqual(refused(message))
  })

  it('takes no pictures of a broken house', async ({ kit }) => {
    kit.write('varianten/a/haus.json', '{')
    expect(await picture(kit)).toEqual(refused('kein gültiges Haus'))
  })

  it('writes nothing into the public repository, also through a link', async ({ kit }) => {
    const link = join(kit.base, 'verweis')
    symlinkSync(join(PROGRAM, 'docs'), link, 'junction')
    for (const folder of [PROGRAM, join(PROGRAM, 'docs', 'bilder', 'neu'), link, join(link, 'neu')]) {
      expect(await picture(kit, '--ordner', folder)).toEqual(refused('nicht in den Ordner des Programms'))
    }
    expect(existsSync(join(PROGRAM, 'docs/bilder'))).toBe(false)
    expect(readdirSync(link)).not.toContain('neu')
    expect(await picture(kit, '--ordner', join(kit.base, 'neu', 'tief'))).toEqual(READY)
  })
})
