import { execFile } from 'node:child_process'
import { readdirSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect } from 'vitest'
import { it, type TestProject } from './testproject.ts'

// What happens before a browser starts. The pictures themselves: pictures.test.ts, with a real browser: browser.e2e.test.ts.

const PROGRAM = join(import.meta.dirname, '..')
const picture = (kit: TestProject, ...args: string[]) =>
  run(kit, join(kit.base, 'fehlt'), '--projekt', kit.root, ...args)
const run = (kit: TestProject, browser: string, ...args: string[]) =>
  new Promise<{ status: number; output: string }>((done) => {
    // A browser that does not exist: a request that gets this far says so.
    const env = { ...process.env, HAUSPLANER_BROWSER: browser, TEMP: kit.base, TMP: kit.base, TMPDIR: kit.base }
    execFile(process.execPath, [join(import.meta.dirname, 'picture-command.ts'), ...args], { env, timeout: 60_000 }, (error, stdout, stderr) => done({ status: error ? Number(error.code ?? NaN) : 0, output: stdout + stderr }))
  })
const refused = (text: string) => ({ status: 1, output: expect.stringContaining(text) })
const READY = refused('Weder Edge noch Chrome gefunden')

describe.concurrent('picture command', () => {
  it('accepts good views', async ({ kit }) => {
    expect(await picture(kit)).toEqual(READY)
    expect(await picture(kit, '--ansicht', 'bauteil=tuer&blick=10', '--ansicht', 'geschoss=eg&punkt=3,2', '--variante', 'a', '--warten', '0')).toEqual(READY)
    expect(await picture(kit, '--warten', '600', ...Array.from({ length: 20 }, () => ['--ansicht', 'aussen=sued']).flat())).toEqual(READY)
  })

  it.for([
    [['--ansicht', 'aussen=oben'], '„aussen“ ist eines von'],
    [['--ansicht', 'aussen=sued', '--ansicht', 'bauteil=gibtsnicht'], 'Ansicht „bauteil=gibtsnicht“: Diese Stelle gibt es nicht'],
    [['--ansicht', 'aussen=sued&variante=a'], '--variante'],
    [Array.from({ length: 21 }, () => ['--ansicht', 'aussen=sued']).flat(), 'Höchstens 20'],
    [['--ansicht', 'geschoss=dg&punkt=5,0.8'], 'dort kann niemand stehen'],
    [['--variante', 'x'], 'Die Variante „x“ gibt es nicht.'],
    [['--warten', '601'], '0 bis 600'],
    [['--warten', '-1'], 'Aufruf'],
    [['--warten', 'x'], '0 bis 600'],
    [['--wort'], 'Aufruf: npm run bild'],
  ] as const)('refuses %j', async ([args, message], { kit }) => {
    expect(await picture(kit, ...args)).toEqual(refused(message))
  })

  it('needs a project and a variant', async ({ kit }) => {
    expect(await run(kit, 'x')).toEqual(refused('Aufruf: npm run bild'))
    rmSync(join(kit.root, 'varianten'), { recursive: true })
    expect(await picture(kit)).toEqual(refused('Noch keine Variante vorhanden'))
  })

  it('ends by itself and leaves nothing behind when the browser does not start', async ({ kit }) => {
    const file = join(kit.base, 'kein programm.exe')
    writeFileSync(file, 'x')
    const { status, output } = await run(kit, file, '--projekt', kit.root)
    // 1 and not the null of a process that had to be stopped.
    expect(status).toBe(1)
    expect(output).toMatch(/ließ sich nicht starten|unerwartet beendet/)
    expect(readdirSync(kit.base).filter((name) => name.startsWith('hausplaner-'))).toEqual([])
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
    expect(await picture(kit, '--ordner', join(kit.base, 'neu', 'tief'))).toEqual(READY)
  })
})
