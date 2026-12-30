import { execFileSync, spawnSync } from 'node:child_process'
import { chmodSync, mkdirSync, mkdtempSync, realpathSync, renameSync, rmSync, statSync, symlinkSync, utimesSync, writeFileSync } from 'node:fs'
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

  it('passes the place on, rounded to some kilometres, and keeps it while the project file is faulty', async () => {
    expect((await load()).state.place).toBeNull()
    write('projekt.json', project({ standort: { breite: 47.98765, laenge: -8.04321 } }))
    const store = await load()
    const place = { breite: 48, laenge: -8, zeitzone: 'Europe/Berlin' }
    expect(store.state.place).toEqual(place)
    write('projekt.json', '{')
    await store.reload()
    expect(store.state.place).toEqual(place)
    write('projekt.json', project({ standort: { breite: 47.951, laenge: 8.04 } }))
    await store.reload()
    expect(store.state.place).toMatchObject({ breite: 48, laenge: 8 })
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

async function serve() {
  const store = await load()
  const page = join(base, 'dist')
  mkdirSync(page)
  writeFileSync(join(page, 'index.html'), '<title>Seite</title>')
  writeFileSync(join(page, 'worker.js'), '')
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
  new Promise<{ status: number; body: string; data: Buffer; headers: IncomingHttpHeaders }>((done, fail) => {
    const headers = {
      Host: options.host ?? `127.0.0.1:${port}`,
      ...(options.site && { 'Sec-Fetch-Site': options.site }),
    }
    request({ agent: false, host: '127.0.0.1', port, path, method: options.method ?? 'GET', headers }, (response) => {
      const parts: Buffer[] = []
      response.on('data', (part) => parts.push(part)).on('end', () => {
        const data = Buffer.concat(parts)
        done({ status: response.statusCode!, body: data.toString(), data, headers: response.headers })
      })
    })
      .on('error', fail)
      .end()
  })

describe('server', () => {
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
    // A worker follows the policy sent with its own file.
    for (const path of ['/', '/worker.js', '/api/stand']) {
      const { headers } = await get(port, path)
      expect(headers['cross-origin-resource-policy']).toBe('same-origin')
      expect(headers['x-content-type-options']).toBe('nosniff')
      expect(headers['content-security-policy']).toContain("frame-ancestors 'none'")
      expect(headers['content-security-policy']).toContain("script-src 'self';")
      expect(headers['content-security-policy']).toContain("default-src 'none';")
      expect(headers['content-security-policy']).toContain("connect-src 'self';")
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

describe('surroundings', () => {
  const png = (width: number, height: number) => {
    const head = Buffer.from('\x89PNG\r\n\x1a\n\0\0\0\rIHDR\0\0\0\0\0\0\0\0', 'latin1')
    head.writeUInt32BE(width, 16)
    head.writeUInt32BE(height, 20)
    return head
  }
  /** A block of a JPEG with its length. */
  const block = (marker: number, bytes: number) => {
    const all = Buffer.alloc(bytes + 4, 1)
    all.set([0xff, marker])
    all.writeUInt16BE(bytes + 2, 2)
    return all
  }
  /** With other blocks before the size, as cameras write it. */
  const jpeg = (width: number, height: number, before = block(0xfe, 3), marker = 0xc2) => {
    const size = Buffer.from([0xff, marker, 0, 11, 8, 0, 0, 0, 0, 1, 0, 0, 0])
    size.writeUInt16BE(height, 5)
    size.writeUInt16BE(width, 7)
    return Buffer.concat([Buffer.from([0xff, 0xd8]), before, size])
  }
  /** This marker has no length. Read as one, it leads past the real size to a false one. */
  const deceiving = (marker: number) => {
    const before = Buffer.alloc(2 + 0xfffe)
    before.set([0xff, marker])
    before.set(jpeg(9000, 9000).subarray(2), 2)
    before.writeUInt16BE(0xfffe, 2)
    return jpeg(10, 10, before)
  }
  const webp = (kind: 'VP8 ' | 'VP8L' | 'VP8X', width: number, height: number) => {
    const head = Buffer.alloc(30)
    head.write('RIFF\0\0\0\0WEBP' + kind, 'latin1')
    if (kind === 'VP8 ') {
      head.writeUInt16LE(width, 26)
      head.writeUInt16LE(height, 28)
    } else if (kind === 'VP8L') {
      head[20] = 0x2f
      head.writeUInt32LE((width - 1) | ((height - 1) << 14), 21)
    } else {
      head.writeUIntLE(width - 1, 24, 3)
      head.writeUIntLE(height - 1, 27, 3)
    }
    return head
  }
  const PNG = png(8192, 1)
  const ID = 'wiese ä/../1'
  const textures = (...list: [string, string][]) => ({
    format: 1, texturen: list.map(([id, bild]) => ({ id, bild, breite: 1, hoehe: 1, hinweis: 'vertraulich' })), boden: { textur: list[0]![0] },
  })
  const image = (file: string, data: Buffer | string) => writeFileSync(join(root, file), data)

  beforeEach(() => {
    write('projekt.json', project({ umgebung: 'umgebung.json' }))
    write('umgebung.json', textures([ID, 'bild.dat']))
    image('bild.dat', PNG)
  })

  it.each([
    ['image/png', PNG], ['image/jpeg', jpeg(8192, 8192)], ['image/webp', webp('VP8 ', 8192, 1)],
    ['image/webp', webp('VP8L', 8192, 1)], ['image/webp', webp('VP8X', 8192, 1)],
    ['image/jpeg', jpeg(8192, 1, block(0xe1, 65_000))], ['image/jpeg', jpeg(8192, 1, Buffer.concat([0xc4, 0xc8, 0xcc].map((marker) => block(marker, 20))), 0xc0)],
    ['image/jpeg', jpeg(8192, 1, Buffer.from([0xff, 0xff]), 0xcf)],
    ['image/png', Buffer.concat([PNG, Buffer.alloc(10 * 1024 * 1024 - PNG.length, 7)])],
  ])('serves %s by its content', async (type, data) => {
    image('bild.dat', data)
    const { port, store } = await serve()
    expect(store.state.problems).toEqual([])
    const { status, headers, data: body } = await get(port, store.state.images[ID]!)
    expect([status, headers['content-type'], body.equals(data)]).toEqual([200, type, true])
    expect(headers['x-content-type-options']).toBe('nosniff')
    expect((await get(port, store.state.images[ID]!, { site: 'cross-site' })).status).toBe(403)
  })

  it('also serves the images of the sky', async () => {
    write('umgebung.json', {
      format: 1, himmel: { oben: '#000000', unten: '#ffffff', bilder: [{ id: 'tal', bild: 'bild.dat', richtung: 0, breite: 90, horizont: 0.5, hinweis: 'vertraulich' }] },
    })
    const { port, store } = await serve()
    expect((await get(port, '/api/stand')).body).not.toMatch(/bild\.dat|vertraulich/)
    expect((await get(port, store.state.images['tal']!)).status).toBe(200)
  })

  it('serves an image with an unusual id', async () => {
    write('umgebung.json', textures(['__proto__', 'bild.dat']))
    const { port, store } = await serve()
    const images = JSON.parse((await get(port, '/api/stand')).body).images
    expect(Object.keys(images)).toEqual(['__proto__'])
    expect(await store.image('__proto__')).not.toBeNull()
  })

  it('tells the browser neither paths nor notes', async () => {
    const { port } = await serve()
    const { body } = await get(port, '/api/stand')
    expect(JSON.parse(body).surroundings.texturen[0].id).toBe(ID)
    expect(body).not.toMatch(/bild\.dat|vertraulich/)
  })

  it.each(['/api/bild', '/api/bild?id=fehlt', '/api/bild?id=bild.dat', '/api/bild?id=../projekt.json', '/api/bild?id=%zz', '/api/bild?id=__proto__', '/api/bild/bild.dat'])(
    'does not serve %s',
    async (path) => {
      const { port } = await serve()
      expect([400, 404]).toContain((await get(port, path)).status)
    },
  )

  it.each<[string, () => void, RegExp]>([
    ['a missing file', () => rmSync(join(root, 'bild.dat')), /fehlt/],
    ['a file that is no image', () => image('bild.dat', '<svg onload="x"/>'), /JPEG, PNG oder WebP/],
    ['a very large file', () => image('bild.dat', Buffer.concat([PNG, Buffer.alloc(10 * 1024 * 1024)])), /zu groß/],
    ['a picture with too many pixels', () => image('bild.dat', png(8193, 1)), /8192 Pixel/],
    ['a high JPEG', () => image('bild.dat', jpeg(1, 8193)), /8192 Pixel/],
    ...[0xc4, 0xc8, 0xcc].map((marker): [string, () => void, RegExp] => [
      `a wide JPEG with block ${marker.toString(16)} before its size`, () => image('bild.dat', jpeg(8193, 1, block(marker, 20))), /8192 Pixel/,
    ]),
    ...[0x01, 0xd0, 0xd7, 0xda].map((marker): [string, () => void, RegExp] => [
      `a JPEG that hides its real size behind ${marker.toString(16)}`, () => image('bild.dat', deceiving(marker)), /JPEG, PNG oder WebP/,
    ]),
    ['a JPEG with an impossible block', () => image('bild.dat', jpeg(10, 10, Buffer.from([0xff, 0xe1, 0, 0]))), /JPEG, PNG oder WebP/],
    ['a JPEG with its size too far back', () => image('bild.dat', jpeg(10, 10, Buffer.concat(Array(5).fill(block(0xe2, 60_000))))), /JPEG, PNG oder WebP/],
    ['a wide WebP', () => image('bild.dat', webp('VP8 ', 8193, 1)), /8192 Pixel/],
    ['a wide lossless WebP', () => image('bild.dat', webp('VP8L', 8193, 1)), /8192 Pixel/],
    ['a high extended WebP', () => image('bild.dat', webp('VP8X', 1, 8193)), /8192 Pixel/],
    ['a picture without size', () => image('bild.dat', PNG.subarray(0, 12)), /JPEG, PNG oder WebP/],
    ['a cut off JPEG', () => image('bild.dat', jpeg(1, 1).subarray(0, 12)), /JPEG, PNG oder WebP/],
    ['a path outside', () => {
      writeFileSync(join(base, 'fremd.png'), PNG)
      write('umgebung.json', textures([ID, '../fremd.png']))
    }, /aus dem Projektordner hinaus/],
    ['a link outside', () => {
      mkdirSync(join(base, 'fremd'))
      writeFileSync(join(base, 'fremd', 'bild.png'), PNG)
      symlinkSync(join(base, 'fremd'), join(root, 'link'), 'junction')
      write('umgebung.json', textures([ID, 'link/bild.png']))
    }, /aus dem Projektordner hinaus/],
    ['a folder', () => write('umgebung.json', textures([ID, 'varianten'])), /JPEG, PNG oder WebP/],
  ])('names %s and shows the rest', async (_, spoil, message) => {
    spoil()
    const { state } = await load()
    expect(state.surroundings!.texturen).toHaveLength(1)
    expect(state.images).toEqual({})
    expect(state.problems).toEqual([
      { file: 'umgebung.json', messages: [expect.stringMatching(message)], kept: false },
    ])
    expect(state.problems[0]!.messages[0]).toContain(ID)
  })

  it('shows only as many large images as the browser can hold', async () => {
    // Five times 40 million pixels are exactly the limit.
    image('bild.dat', png(8000, 5000))
    image('klein.png', png(1, 1))
    const sky = (...ids: string[]) => ({
      oben: '#000000', unten: '#ffffff', bilder: ids.map((id) => ({ id, bild: id === 'zu viel' ? 'klein.png' : 'bild.dat', richtung: 0, breite: 90, horizont: 0.5 })),
    })
    write('umgebung.json', { ...textures(['a', 'bild.dat'], ['b', 'bild.dat'], ['c', 'bild.dat'], ['d', 'bild.dat']), himmel: sky('e', 'zu viel') })
    const { state } = await load()
    expect(Object.keys(state.images)).toEqual(['a', 'b', 'c', 'd', 'e'])
    expect(state.problems).toEqual([{ file: 'umgebung.json', messages: [expect.stringMatching(/„zu viel“.*zusammen/)], kept: false }])
  })

  it.skipIf(process.platform === 'win32')('refuses a pipe without waiting for it', async () => {
    rmSync(join(root, 'bild.dat'))
    execFileSync('mkfifo', [join(root, 'bild.dat')])
    const { state } = await load()
    expect(state.problems).toMatchObject([{ messages: [expect.stringMatching(/JPEG, PNG oder WebP/)] }])
  })

  it.each<[string, () => void]>([
    ['too large', () => image('bild.dat', Buffer.concat([PNG, Buffer.alloc(10 * 1024 * 1024)]))],
    ['too wide', () => image('bild.dat', png(8193, 1))],
    ['missing', () => rmSync(join(root, 'bild.dat'))],
  ])('does not serve an image that is %s since loading', async (_, spoil) => {
    const { port, store } = await serve()
    spoil()
    expect((await get(port, store.state.images[ID]!)).status).toBe(404)
  })

  it('does not serve other content put in place of the image', async () => {
    const { port, store } = await serve()
    image('bild.dat', 'geheim')
    const { status, body } = await get(port, store.state.images[ID]!)
    expect([status, body.includes('geheim')]).toEqual([404, false])
  })

  it('does not serve an image behind a link made after loading', async () => {
    mkdirSync(join(root, 'ordner'))
    image('ordner/bild.png', PNG)
    write('umgebung.json', textures([ID, 'ordner/bild.png']))
    const { port, store } = await serve()
    expect((await get(port, store.state.images[ID]!)).status).toBe(200)
    mkdirSync(join(base, 'fremd'))
    writeFileSync(join(base, 'fremd', 'bild.png'), PNG)
    rmSync(join(root, 'ordner'), { recursive: true })
    symlinkSync(join(base, 'fremd'), join(root, 'ordner'), 'junction')
    expect((await get(port, store.state.images[ID]!)).status).toBe(404)
  })

  it('gives only a changed image a new address', async () => {
    write('umgebung.json', textures([ID, 'bild.dat'], ['b', 'b.png']))
    image('b.png', PNG)
    const store = await load()
    const before = store.state.images
    image('bild.dat', Buffer.concat([PNG, PNG]))
    await store.reload()
    expect(store.state.images[ID]).not.toBe(before[ID])
    expect(store.state.images['b']).toBe(before['b'])
  })

  it('gives a new address for the same size at another time, and for another file', async () => {
    const store = await load()
    const seen = [store.state.images[ID]]
    const file = join(root, 'bild.dat')
    utimesSync(file, 1_000_000, 1_000_000)
    await store.reload()
    seen.push(store.state.images[ID])
    image('b.png', PNG)
    utimesSync(join(root, 'b.png'), 1_000_000, 1_000_000)
    expect(statSync(join(root, 'b.png')).mtimeMs).toBe(statSync(file).mtimeMs)
    write('umgebung.json', textures([ID, 'b.png']))
    await store.reload()
    seen.push(store.state.images[ID])
    expect(new Set(seen).size).toBe(3)
  })

  it('keeps the last valid description, and forgets it when the project no longer names one', async () => {
    const store = await load()
    write('umgebung.json', '{')
    await store.reload()
    expect(store.state.surroundings!.texturen).toHaveLength(1)
    expect(Object.keys(store.state.images)).toEqual([ID])
    expect(store.state.problems).toMatchObject([{ file: 'umgebung.json', kept: true }])
    write('projekt.json', project())
    await store.reload()
    expect(store.state).toMatchObject({ surroundings: null, images: {}, problems: [] })
    expect(await store.image(ID)).toBeNull()
  })

  it('names textures of a house that are missing, and shows the house', async () => {
    const material = { id: 'eiche', name: 'Eiche', farbe: '#b48a5e', textur: ID }
    write('varianten/a/haus.json', { ...testHouse(), materialien: [material] })
    write('umgebung.json', { format: 1 })
    const store = await load()
    const missing = [{ file: 'varianten/a/haus.json', messages: [expect.stringMatching(/„eiche“.*Textur/)], kept: false }]
    expect(store.state.problems).toEqual(missing)
    expect(store.state.variants.find((v) => v.id === 'a')!.house).toMatchObject({ materialien: [material] })
    write('umgebung.json', textures([ID, 'bild.dat']))
    await store.reload()
    expect(store.state.problems).toEqual([])
    write('projekt.json', project())
    await store.reload()
    expect(store.state.problems).toEqual(missing)
  })
  it('names unknown neighbours but shows everything else', async () => {
    write('umgebung.json', { format: 1, gebaeude: [{ name: 'Fremd' }] })
    const { state } = await load()
    expect(state.surroundings).not.toBeNull()
    expect(state.problems).toEqual([{ file: 'umgebung.json', messages: [expect.stringMatching(/„Fremd“/)], kept: false }])
  })
})

describe('models of neighbours', () => {
  const MODEL = 'nachbar.json'
  const placed = (change: object = {}) => ({ ...testHouse(), name: 'Modell', lage: { bezugspunkt: [20, 0], drehung: 0, ok_eg_nn: 101 }, ...change })
  const buildings = (...paths: string[]) => ({ format: 1, gebaeude: paths.map((modell) => ({ name: 'Nachbar', modell })) })
  beforeEach(() => {
    const plot = testPlot()
    plot.nachbargebaeude![0]!.grundriss = [[20, 0], [30, 0], [30, 8], [20, 8]]
    write('grundstueck.json', plot)
    write('projekt.json', project({ umgebung: 'umgebung.json' }))
    write('umgebung.json', buildings(MODEL))
    write(MODEL, placed())
  })

  it('come with the state by name, without their path', async () => {
    const { state } = await load()
    expect(state.problems).toEqual([])
    expect(state.models.Nachbar!.name).toBe('Modell')
    expect(JSON.stringify(state)).not.toContain(MODEL)
  })
  it('do not bring their rooms along', async () => {
    const house = placed()
    Object.assign(house.geschosse[0]!, { raeume: [{ id: 'r', name: 'Schlafzimmer', umriss: [[1, 1], [2, 1], [2, 2]], bodenaufbau: 'b' }] })
    write(MODEL, { ...house, bodenaufbauten: [{ id: 'b', name: 'Parkett', schichten: [{ material: 'Eiche', dicke: 0.02 }] }] })
    const { state } = await load()
    expect(state.problems).toEqual([])
    expect(state.models.Nachbar).toBeDefined()
    expect(JSON.stringify(state)).not.toMatch(/Schlafzimmer|Parkett|Eiche/)
  })
  it.each<[string, () => void, string, RegExp]>([
    ['has too many parts', () => {
      const house = placed()
      house.aussen = { terrassen: Array.from({ length: 1000 }, (_, i) => ({ id: `t${i}`, name: 'T', umriss: house.geschosse[0]!.umriss, hoehe_ok: 0 })), treppen: [], nebengebaeude: [] }
      write(MODEL, house)
    }, MODEL, /1000/],
    ['is missing', () => rmSync(join(root, MODEL)), MODEL, /fehlt/],
    ['is no house', () => write(MODEL, { ...placed(), geschosse: [] }), MODEL, /geschosse/],
    ['lies outside the project', () => {
      writeFileSync(join(base, 'fremd.json'), JSON.stringify(placed()))
      write('umgebung.json', buildings('../fremd.json'))
    }, '../fremd.json', /hinaus/],
  ])('are reported and left out when the file %s', async (_, change, file, message) => {
    change()
    const { state } = await load()
    expect(state.problems).toEqual([{ file, messages: [expect.stringMatching(message)], kept: false }])
    expect(state.models).toEqual({})
    expect(state.surroundings).not.toBeNull()
  })
  it('keep the last valid state', async () => {
    const store = await load()
    write(MODEL, '{')
    await store.reload()
    expect(store.state.models.Nachbar!.name).toBe('Modell')
    expect(store.state.problems).toMatchObject([{ file: MODEL, kept: true }])
    write(MODEL, placed({ name: 'Neu' }))
    await store.reload()
    expect(store.state.models.Nachbar!.name).toBe('Neu')
    expect(store.state.problems).toEqual([])
  })
  it('can share one file', async () => {
    const plot = testPlot()
    const grundriss: [number, number][] = [[20, 0], [30, 0], [30, 8], [20, 8]]
    plot.nachbargebaeude = ['A', 'B'].map((name) => ({ name, grundriss, hoehe_m: null }))
    write('grundstueck.json', plot)
    write('umgebung.json', { format: 1, gebaeude: ['A', 'B'].map((name) => ({ name, modell: MODEL })) })
    const { state } = await load()
    expect(state.problems).toEqual([])
    expect(Object.keys(state.models)).toEqual(['A', 'B'])
  })
  it('disappear when no longer named', async () => {
    const store = await load()
    write('umgebung.json', { format: 1 })
    await store.reload()
    expect(store.state.models).toEqual({})
    write(MODEL, '{')
    write('umgebung.json', buildings(MODEL))
    await store.reload()
    expect(store.state.models).toEqual({})
  })
  it('are shown but reported when they stand beside their footprint', async () => {
    write(MODEL, placed({ lage: { bezugspunkt: [50, 0], drehung: 0, ok_eg_nn: 101 } }))
    const { state } = await load()
    expect(state.models.Nachbar).toBeDefined()
    expect(state.problems).toEqual([{ file: 'umgebung.json', messages: [expect.stringMatching(/„Nachbar“.*Grundriss/)], kept: false }])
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
