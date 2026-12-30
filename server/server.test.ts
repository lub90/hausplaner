import { execFileSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { request, type IncomingHttpHeaders } from 'node:http'
import type { AddressInfo } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { testHouse, testPlot } from '../kern/testhouse.ts'
import { readArgs } from './args.ts'
import { createAppServer, listen } from './http.ts'
import { ProjectStore } from './load.ts'
import { watchProject } from './watch.ts'

let base: string
let root: string
const cleanup: (() => void)[] = []

const write = (file: string, content: unknown) =>
  writeFileSync(join(root, file), typeof content === 'string' ? content : JSON.stringify(content))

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
    expect(store.state.variants[0]!.house!.name).toBe('Testhaus')
    expect(store.state.problems).toEqual([{ file: 'varianten/a/haus.json', messages: [expect.stringMatching(message)] }])
    write('varianten/a/haus.json', { ...testHouse(), name: 'Neu' })
    await store.reload()
    expect(store.state.variants[0]!.house!.name).toBe('Neu')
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
    for (const grundstueck of ['../geheim.json', join(base, 'geheim.json')]) {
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
    execFileSync('git', ['init', '-q', root])
    execFileSync('git', ['-C', root, 'config', 'core.hooksPath', '.githooks'])
    // The setting alone blocks nothing.
    expect((await load()).state.warnings).toEqual([expect.stringMatching(/Push-Sperre/)])
    mkdirSync(join(root, '.githooks'))
    write('.githooks/pre-push', '#!/bin/sh\nexit 1\n')
    expect((await load()).state.warnings).toEqual([])
  })
})

describe('server', () => {
  async function serve() {
    const store = await load()
    const page = join(base, 'dist')
    mkdirSync(page)
    writeFileSync(join(page, 'index.html'), '<title>Seite</title>')
    writeFileSync(join(base, 'geheim.txt'), 'geheim')
    const app = createAppServer(store, page)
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
      request({ host: '127.0.0.1', port, path, method: options.method ?? 'GET', headers }, (response) => {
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
      expect(headers['access-control-allow-origin']).toBeUndefined()
    }
    expect((await get(port, '/api/ereignisse', { site: 'cross-site' })).status).toBe(403)
    expect((await get(port, '/api/stand', { site: 'same-origin' })).status).toBe(200)
  })

  it('does not pass on fields the view does not know', async () => {
    write('grundstueck.json', { ...testPlot(), notiz: 'vertraulich', grundstueck: { ...testPlot().grundstueck, nummer: 'vertraulich' } })
    const { port } = await serve()
    expect((await get(port, '/api/stand')).body).not.toContain('vertraulich')
  })

  it('only reads', async () => {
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
    expect((await reader.read()).value).toMatch(/data: \d/)
    expect(JSON.parse((await get(port, '/api/stand')).body).variants[0].house.name).toBe('Geändert')
    await reader.cancel()
  })
})

describe('arguments', () => {
  it('takes folder and port', () => {
    expect(readArgs(['--projekt', root, '--port', '5000'])).toEqual({ project: root, port: 5000 })
    expect(readArgs([`--projekt=${root}`]).port).toBe(4173)
  })
  it.each([[[]], [['--projekt']], [['--projekt', 'gibt-es-nicht']], [['--projekt', '.', '--port', 'x']], [['--projekt', '.', '--foo']], [['.']]])(
    'refuses %j',
    (argv) => expect(() => readArgs(argv)).toThrow(),
  )
})
