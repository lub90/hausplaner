import { execFileSync, spawnSync } from 'node:child_process'
import { chmodSync, mkdirSync, mkdtempSync, realpathSync, renameSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { request, type IncomingHttpHeaders } from 'node:http'
import type { AddressInfo } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { testHouse, testPlot } from '../kern/testhouse.ts'
import { readArgs } from './args.ts'
import { createAppServer, listen } from './http.ts'
import { ProjectStore } from './load.ts'
import { States } from './states.ts'
import { watchProject } from './watch.ts'

let base: string
let root: string
const cleanup: (() => void)[] = []

const write = (file: string, content: unknown) =>
  writeFileSync(join(root, file), typeof content === 'string' ? content : JSON.stringify(content))

const addVariant = (name: string) => {
  mkdirSync(join(root, 'varianten', name), { recursive: true })
  write(`varianten/${name}/haus.json`, testHouse())
}

const project = (change: object = {}) => ({
  format: 1, name: 'Test', vertraulich: false, grundstueck: 'grundstueck.json', aktive_variante: 'a', ...change,
})

beforeEach(() => {
  base = realpathSync(mkdtempSync(join(tmpdir(), 'haus planer ')))
  root = join(base, 'mein projekt')
  mkdirSync(join(root, 'varianten', 'a'), { recursive: true })
  write('projekt.json', project())
  write('grundstueck.json', testPlot())
  write('varianten/a/haus.json', testHouse())
})

afterEach(() => {
  for (const undo of cleanup.splice(0)) undo()
  rmSync(base, { recursive: true, force: true, maxRetries: 5 })
})

async function load() {
  const store = new ProjectStore(root)
  await store.reload()
  return store
}

describe('store', () => {
  it('loads a project whose path has spaces', async () => {
    const { state } = await load()
    expect(state).toMatchObject({ name: 'Test', activeVariant: 'a', problems: [], warnings: [] })
    expect(state.variants[0]!.house!.name).toBe('Testhaus')
  })

  it.each([
    ['broken', '{"format": 1, "na', /Kein gültiges JSON/],
    ['empty', '', /leer/],
    ['invalid', JSON.stringify({ ...testHouse(), geschosse: [] }), /geschosse/],
  ])('keeps the last valid house when the file is %s, and recovers', async (_, content, message) => {
    const store = await load()
    write('varianten/a/haus.json', content)
    await store.reload()
    expect(store.state.variants[0]).toMatchObject({ current: false, house: { name: 'Testhaus' } })
    expect(store.state.problems).toEqual([{ file: 'varianten/a/haus.json', messages: [expect.stringMatching(message)], kept: true }])
    write('varianten/a/haus.json', { ...testHouse(), name: 'Neu' })
    await store.reload()
    expect(store.state.variants[0]).toMatchObject({ current: true, house: { name: 'Neu' } })
    expect(store.state.problems).toEqual([])
  })

  it('keeps house, plot and project when their files are deleted', async () => {
    const store = await load()
    rmSync(join(root, 'varianten/a/haus.json'))
    rmSync(join(root, 'grundstueck.json'))
    await store.reload()
    expect(store.state.variants[0]!.house).not.toBeNull()
    expect(store.state.plot).not.toBeNull()
    expect(store.state.problems.map((p) => p.file)).toEqual(['grundstueck.json', 'varianten/a/haus.json'])
    rmSync(join(root, 'projekt.json'))
    await store.reload()
    expect(store.state.name).toBe('Test')
    expect(store.state.variants).toHaveLength(1)
  })

  it('offers all variants, sorted, starting with the active one', async () => {
    addVariant('c')
    addVariant('b')
    write('projekt.json', project({ aktive_variante: 'b' }))
    const { state } = await load()
    expect(state.variants.map((v) => v.id)).toEqual(['a', 'b', 'c'])
    expect(state.activeVariant).toBe('b')
  })

  it('names an unknown active variant and starts with the first', async () => {
    write('projekt.json', project({ aktive_variante: 'x' }))
    const { state } = await load()
    expect(state.activeVariant).toBe('a')
    expect(state.problems).toEqual([{ file: 'projekt.json', messages: [expect.stringMatching(/„x“ gibt es nicht/)], kept: false }])
  })

  it('does not claim a last valid state where there never was one', async () => {
    addVariant('b')
    write('varianten/b/haus.json', '{')
    const { state } = await load()
    expect(state.variants[0]).toMatchObject({ current: true, house: { name: 'Testhaus' } })
    expect(state.variants[1]).toMatchObject({ current: false, house: null })
    expect(state.problems).toMatchObject([{ file: 'varianten/b/haus.json', kept: false }])
    write('projekt.json', project({ varianten: 'fehlt', aktive_variante: null }))
    expect((await load()).state.problems).toMatchObject([{ file: 'fehlt', kept: false }])
  })

  it.each([[testHouse(), true], ['{', false]])('says whether a house is still shown when the folder is gone', async (house, kept) => {
    write('varianten/a/haus.json', house)
    const store = await load()
    renameSync(join(root, 'varianten'), join(root, 'anders'))
    await store.reload()
    expect(store.state.problems[0]).toMatchObject({ file: 'varianten', kept })
    expect(store.state.variants[0]!.current).toBe(false)
  })

  it('survives an unexpected error and works again afterwards', async () => {
    addVariant('b')
    const store = await load()
    const spy = vi.spyOn(String.prototype, 'localeCompare').mockImplementationOnce(() => {
      throw new Error('kaputt')
    })
    cleanup.push(() => spy.mockRestore())
    await store.reload()
    expect(store.state.problems[0]!.messages[0]).toMatch(/Unerwarteter Fehler.*kaputt/)
    expect(store.state.problems[0]!.kept).toBe(true)
    expect(store.state.variants.map((v) => v.current)).toEqual([false, false])
    await store.reload()
    expect(store.state.problems).toEqual([])
  })

  it('runs overlapping reloads one after another, so a slow old one never wins', async () => {
    for (let i = 0; i < 60; i++) addVariant(`v${i}`)
    mkdirSync(join(root, 'leer'))
    const store = await load()
    const slow = store.reload()
    await new Promise((done) => setTimeout(done, 5))
    write('projekt.json', project({ varianten: 'leer', aktive_variante: null }))
    await Promise.all([slow, store.reload()])
    expect(store.state.version).toBe(3)
    expect(store.state.variants).toEqual([])
  })

  it('drops a variant whose folder was removed', async () => {
    const store = await load()
    rmSync(join(root, 'varianten/a'), { recursive: true })
    await store.reload()
    expect(store.state.variants).toEqual([])
    expect(store.state.problems[0]!.messages[0]).toMatch(/„a“ gibt es nicht/)
  })

  it('shows the plot of a project without variants', async () => {
    write('projekt.json', project({ aktive_variante: null }))
    rmSync(join(root, 'varianten/a'), { recursive: true })
    const { state } = await load()
    expect(state).toMatchObject({ activeVariant: null, variants: [], problems: [] })
    expect(state.plot).not.toBeNull()
  })

  it('refuses references that leave the project', async () => {
    writeFileSync(join(base, 'geheim.json'), JSON.stringify(testPlot()))
    for (const grundstueck of ['../geheim.json', join(base, 'geheim.json'), '../gibt-es-nicht.json']) {
      write('projekt.json', project({ grundstueck }))
      const { state } = await load()
      expect(state.plot).toBeNull()
      expect(state.problems[0]!.messages[0]).toMatch(/aus dem Projektordner hinaus/)
    }
  })

  it('refuses a variants folder outside the project', async () => {
    mkdirSync(join(base, 'fremd', 'b'), { recursive: true })
    writeFileSync(join(base, 'fremd', 'b', 'haus.json'), JSON.stringify(testHouse()))
    write('projekt.json', project({ varianten: '../fremd', aktive_variante: null }))
    const { state } = await load()
    expect(state.variants).toEqual([])
    expect(state.problems[0]!.messages[0]).toMatch(/aus dem Projektordner hinaus/)
  })

  it('does not quote the content of a broken file', async () => {
    write('grundstueck.json', 'token=geheim')
    expect(JSON.stringify((await load()).state)).not.toContain('token')
  })

  it('refuses very large files', async () => {
    write('grundstueck.json', ' '.repeat(5 * 1024 * 1024 + 1))
    expect((await load()).state.problems[0]!.messages[0]).toMatch(/zu groß/)
  })

  it('refuses links that leave the project', async () => {
    mkdirSync(join(base, 'fremd'))
    writeFileSync(join(base, 'fremd', 'haus.json'), JSON.stringify(testHouse()))
    writeFileSync(join(base, 'fremd', 'plot.json'), JSON.stringify(testPlot()))
    // Junctions need no special rights on Windows.
    symlinkSync(join(base, 'fremd'), join(root, 'link'), 'junction')
    write('projekt.json', project({ grundstueck: 'link/plot.json' }))
    const { state } = await load()
    expect(state.plot).toBeNull()
    expect(state.problems[0]!.messages[0]).toMatch(/aus dem Projektordner hinaus/)
  })

  it('warns when a confidential project has no push lock', async () => {
    write('projekt.json', project({ vertraulich: undefined }))
    // Without git there is no lock either.
    expect((await load()).state.warnings).toHaveLength(1)
    execFileSync('git', ['init', '-q', root])
    execFileSync('git', ['-C', root, 'config', 'core.hooksPath', '.githooks'])
    // The setting alone blocks nothing.
    expect((await load()).state.warnings).toEqual([expect.stringMatching(/Push-Sperre/)])
    mkdirSync(join(root, '.githooks'))
    write('.githooks/pre-push', '#!/bin/sh\nexit 1\n')
    chmodSync(join(root, '.githooks/pre-push'), 0o755)
    expect((await load()).state.warnings).toEqual([])
  })
})

it.skipIf(process.platform === 'win32')('warns when the push lock is not executable', async () => {
  write('projekt.json', project({ vertraulich: true }))
  execFileSync('git', ['init', '-q', root])
  write('.git/hooks/pre-push', '#!/bin/sh\nexit 1\n')
  chmodSync(join(root, '.git/hooks/pre-push'), 0o644)
  expect((await load()).state.warnings).toHaveLength(1)
})

it('warns even when the project file cannot be read', async () => {
  write('projekt.json', '{')
  const { state } = await load()
  expect(state).toMatchObject({ name: null, plot: null, problems: [{ file: 'projekt.json', kept: false }] })
  expect(state.warnings).toHaveLength(1)
})

describe('watcher', () => {
  const pause = (ms: number) => new Promise((done) => setTimeout(done, ms))
  it('reports a burst once, and nothing from inside .git but its configuration', async () => {
    mkdirSync(join(root, '.git'))
    // Late events of the set-up must not count.
    await pause(300)
    let calls = 0
    /** Notices may come late on a busy computer, but no more than expected. */
    const reported = async (count: number) => {
      await vi.waitFor(() => expect(calls).toBeGreaterThanOrEqual(count), { timeout: 20_000 })
      await pause(300)
      expect(calls).toBe(count)
    }
    cleanup.push(watchProject(root, () => calls++))
    await pause(100)
    write('.git/index', 'x')
    await pause(300)
    expect(calls).toBe(0)
    write('.git/config', 'x')
    await reported(1)
    // A new commit or name changes the list of states.
    mkdirSync(join(root, '.git/logs'))
    write('.git/logs/HEAD', 'x')
    await reported(2)
    mkdirSync(join(root, '.git/refs/tags/stand'), { recursive: true })
    await pause(300)
    calls = 0
    write('.git/refs/tags/v1', 'x')
    await pause(300)
    expect(calls).toBe(0)
    write('.git/refs/tags/stand/x', 'x')
    await reported(1)
    for (let i = 0; i < 5; i++) write('varianten/a/haus.json', { ...testHouse(), name: `${i}` })
    await reported(2)
  })
})

describe('check command', () => {
  const check = (folder = root) => {
    const { status, stdout, stderr } = spawnSync(process.execPath, [join(import.meta.dirname, 'check.ts'), '--projekt', folder], { encoding: 'utf8' })
    return { status, output: stdout + stderr }
  }
  it('accepts a sound project', () => {
    write('varianten/a/haus.json', { ...testHouse(), lage: { bezugspunkt: [0, 0], drehung: 0, ok_eg_nn: 100 } })
    const { status, output } = check()
    expect(output).toContain('in Ordnung  a')
    expect(output).toContain('Oberkante Erdgeschoss 100,00 m über NN, Gelände an den Hausecken 99,70 bis 99,70 m')
    expect(status).toBe(0)
  })
  it('fails for a broken file and names file and field', () => {
    write('varianten/a/haus.json', { ...testHouse(), lage: { bezugspunkt: [0, 0], ok_eg_nn: 100 } })
    const { status, output } = check()
    expect(output).toMatch(/FEHLER +varianten\/a\/haus\.json: lage\.drehung/)
    expect(status).toBe(1)
  })
  it('only mentions hints', () => {
    write('varianten/a/haus.json', { ...testHouse(), lage: { bezugspunkt: [0, 0], drehung: 0, ok_eg_nn: 101 } })
    const { status, output } = check()
    expect(output).toMatch(/Hinweis +Tür „tuer“/)
    expect(status).toBe(0)
  })
  it('counts points and conversations and mentions links that lead nowhere', () => {
    mkdirSync(join(root, 'punkte'))
    const head = 'id: 001\ntitel: T\nstatus: offen\nmit: x\nprioritaet: hoch\nangelegt: 2026-01-01'
    writeFileSync(join(root, 'punkte/001.md'), `---\n${head}\nort: { bauteil: gibtesnicht }\n---\n`)
    const good = check()
    expect(good.output).toContain('1 Punkt, 0 Gespräche')
    expect(good.output).toMatch(/Hinweis +Punkt 001: .*„gibtesnicht“/)
    expect(good.status).toBe(0)
    writeFileSync(join(root, 'punkte/002.md'), `---\n${head.replace('offen', 'fertig')}\n---\n`)
    const bad = check()
    expect(bad.output).toMatch(/FEHLER +punkte\/002\.md: status/)
    expect(bad.status).toBe(1)
  })
  it('fails without a project folder', () => {
    const { status, output } = check(join(base, 'fehlt'))
    expect(output).toContain('Projektordner nicht gefunden')
    expect(status).toBe(1)
  })
})

describe('server', () => {
  async function serve() {
    const store = await load()
    const page = join(base, 'dist')
    mkdirSync(page)
    writeFileSync(join(page, 'index.html'), '<title>Seite</title>')
    writeFileSync(join(base, 'geheim.txt'), 'geheim')
    const app = createAppServer(store, page, new States(store))
    await new Promise<void>((done) => listen(app.server, 0, done))
    cleanup.push(() => {
      app.server.closeAllConnections()
      app.server.close()
    })
    return { ...app, store, port: (app.server.address() as AddressInfo).port }
  }

  /** node:http, because fetch normalises paths and forbids setting Host. */
  const get = (port: number, path: string, options: { host?: string; method?: string; site?: string } = {}) =>
    new Promise<{ status: number; body: string; headers: IncomingHttpHeaders }>((done, fail) => {
      const headers = {
        Host: options.host ?? `127.0.0.1:${port}`,
        ...(options.site && { 'Sec-Fetch-Site': options.site }),
      }
      request({ agent: false, host: '127.0.0.1', port, path, method: options.method ?? 'GET', headers }, (response) => {
        let body = ''
        response.on('data', (part) => (body += part)).on('end', () => done({ status: response.statusCode!, body, headers: response.headers }))
      })
        .on('error', fail)
        .end()
    })

  it('serves the page and the model', async () => {
    const { port } = await serve()
    expect((await get(port, '/')).body).toContain('Seite')
    expect(JSON.parse((await get(port, '/api/stand')).body)).toMatchObject({ name: 'Test' })
    expect((await get(port, '/', { host: `localhost:${port}` })).status).toBe(200)
  })

  it('refuses foreign host names', async () => {
    const { port } = await serve()
    expect((await get(port, '/api/stand', { host: `evil.example:${port}` })).status).toBe(403)
  })

  it('listens on this computer only', async () => {
    const { server } = await serve()
    expect((server.address() as AddressInfo).address).toBe('127.0.0.1')
  })

  it('keeps other pages from embedding or reading anything', async () => {
    const { port } = await serve()
    for (const path of ['/', '/api/stand']) {
      const { headers } = await get(port, path)
      expect(headers['cross-origin-resource-policy']).toBe('same-origin')
      expect(headers['x-content-type-options']).toBe('nosniff')
      expect(headers['content-security-policy']).toContain("frame-ancestors 'none'")
      expect(headers['content-security-policy']).toContain("script-src 'self';")
      expect(headers['access-control-allow-origin']).toBeUndefined()
    }
    for (const path of ['/api/ereignisse', '/api/stand']) {
      expect((await get(port, path, { site: 'cross-site' })).status).toBe(403)
    }
    expect((await get(port, '/api/stand', { site: 'same-origin' })).status).toBe(200)
  })

  it('does not pass on fields the view does not know', async () => {
    write('grundstueck.json', { ...testPlot(), notiz: 'vertraulich', grundstueck: { ...testPlot().grundstueck, nummer: 'vertraulich' } })
    const { port } = await serve()
    expect((await get(port, '/api/stand')).body).not.toContain('vertraulich')
  })

  it('does not accept changes of the model', async () => {
    const { port } = await serve()
    expect((await get(port, '/api/stand', { method: 'POST' })).status).toBe(405)
  })

  it.each(['/../geheim.txt', '/..%2fgeheim.txt', '/..%5cgeheim.txt', '/%2e%2e/geheim.txt', '/%00', '/%zz', '/fehlt.js'])(
    'does not serve %s',
    async (path) => {
      const { port } = await serve()
      const { status, body } = await get(port, path)
      expect([400, 404]).toContain(status)
      expect(body).not.toContain('geheim')
    },
  )

  it('tells open pages about a saved file', async () => {
    const { port, store, announce } = await serve()
    cleanup.push(
      watchProject(root, async () => {
        await store.reload()
        announce()
      }),
    )
    const stream = await fetch(`http://127.0.0.1:${port}/api/ereignisse`)
    const reader = stream.body!.pipeThrough(new TextDecoderStream()).getReader()
    expect((await reader.read()).value).toContain('data: 1')
    write('varianten/a/haus.json', { ...testHouse(), name: 'Geändert' })
    // A late notice about the set-up may come first.
    let name = ''
    while (name !== 'Geändert') {
      expect((await reader.read()).value).toMatch(/data: \d/)
      name = JSON.parse((await get(port, '/api/stand')).body).variants[0].house.name
    }
    await reader.cancel()
  })
})

describe('arguments', () => {
  it('takes folder and port', () => {
    expect(readArgs(['--projekt', root, '--port', '5000'])).toEqual({ project: root, port: 5000 })
    expect(readArgs([`--projekt=${root}`]).port).toBe(4173)
  })
  it.each<[string[], RegExp]>([
    [[], /^Aufruf/],
    [['--projekt'], /^Aufruf/],
    [['--projekt', 'gibt-es-nicht'], /nicht gefunden/],
    [['--projekt', '.', '--port', 'x'], /Ungültiger Port „x“/],
    [['--projekt', '.', '--port=-1'], /Ungültiger Port „-1“/],
    [['--projekt', '.', '--port', '65536'], /Ungültiger Port „65536“/],
    [['--projekt', '.', '--foo'], /Unbekannte Angabe „--foo“/],
    [['.'], /Unbekannte Angabe „\.“/],
  ])('refuses %j', (argv, message) => expect(() => readArgs(argv)).toThrow(message))
})
