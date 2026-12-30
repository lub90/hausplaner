import { execFileSync } from 'node:child_process'
import { mkdirSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { request } from 'node:http'
import type { AddressInfo } from 'node:net'
import { join } from 'node:path'
import { describe, expect, vi } from 'vitest'
import { createAppServer, listen } from './http.ts'
import { ProjectStore } from './load.ts'
import { readPdf } from './readpdf.ts'
import { States } from './states.ts'
import { house, it as base, type TestProject } from './testproject.ts'

interface Options {
  method?: string
  headers?: Record<string, string>
  body?: string
}

async function serve(kit: TestProject) {
  const store = new ProjectStore(kit.root)
  await store.reload()
  const page = join(kit.base, 'dist')
  mkdirSync(page)
  writeFileSync(join(page, 'index.html'), 'Seite')
  const states = new States(store)
  const { server } = createAppServer(store, page, states)
  await new Promise<void>((done) => listen(server, 0, done))
  const port = (server.address() as AddressInfo).port
  const send = (path: string, { method = 'GET', headers = {}, body }: Options = {}) =>
    new Promise<{ status: number; body: any; pdf?: Buffer }>((done, fail) => {
      const call = request({ agent: false, host: '127.0.0.1', port, path, method, headers: { Host: `127.0.0.1:${port}`, 'Content-Length': String(Buffer.byteLength(body ?? '')), ...headers } }, (response) => {
        const parts: Buffer[] = []
        response.on('data', (part) => parts.push(part)).on('end', () => {
          const type = response.headers['content-type']
          const raw = Buffer.concat(parts)
          const text = raw.toString('utf8')
          done({ status: response.statusCode!, body: type?.startsWith('application/json') ? JSON.parse(text) : text, ...(type === 'application/pdf' && { pdf: raw }) })
        })
      })
      call.on('error', fail)
      call.end(body)
    })
  const own = { Origin: `http://127.0.0.1:${port}`, 'Content-Type': 'application/json' }
  const post = (path: string, data: unknown, headers: Record<string, string> = {}) =>
    send(path, { method: 'POST', headers: { ...own, ...headers }, body: typeof data === 'string' ? data : JSON.stringify(data) })
  return { server, store, states, port, own, send, post }
}

const it = base.extend('app', async ({ kit }, { onCleanup }) => {
  const app = await serve(kit)
  onCleanup(() => {
    app.server.closeAllConnections()
    app.server.close()
  })
  return app
})

const SAVE = '/api/staende/speichern'
const RESTORE = '/api/staende/wiederherstellen'

describe.concurrent('states over HTTP', () => {
  it('saves, lists, shows and restores', async ({ kit, app }) => {
    const { status, body } = await app.post(SAVE, { variante: 'a', name: 'Erster' })
    expect({ status, body }).toMatchObject({ status: 200, body: { created: true, name: 'Erster' } })
    kit.write('varianten/a/haus.json', house('zwei'))
    expect((await app.send('/api/staende?variante=a')).body).toMatchObject({ unsaved: true, states: [{ names: ['Erster'] }] })
    expect((await app.send(`/api/haus?variante=a&stand=${body.commit}`)).body.name).toBe('eins')
    expect((await app.post(RESTORE, { variante: 'a', stand: body.commit })).body).toMatchObject({ changed: true })
    expect(JSON.parse(kit.read('varianten/a/haus.json')).name).toBe('eins')
  })

  it('creates a point, changes it, and refuses the change of an old version', async ({ kit, app }) => {
    const punkt = { titel: 'Frage', status: 'offen', mit: ['architekt'], prioritaet: 'hoch', regeln: [], varianten: [], ort: { punkt: [1, 2] }, text: 'x' }
    const POINT = '/api/punkte/speichern'
    expect(await app.post(POINT, { datei: null, fassung: null, punkt })).toEqual({ status: 200, body: { file: 'punkte/001-frage.md', id: '001' } })
    expect(kit.read('punkte/001-frage.md')).toContain('titel: Frage')
    const [created] = (await app.send('/api/stand')).body.points
    const change = { datei: created.file, fassung: created.revision, punkt: { ...punkt, status: 'geklaert', text: 'y'.repeat(100_000) } }
    expect((await app.post(POINT, change)).status).toBe(200)
    expect(kit.read(created.file)).toContain('status: geklaert')
    // The answer comes after loading, so the page never shows the old point again.
    expect((await app.send('/api/stand')).body.points).toMatchObject([{ status: 'geklaert' }])
    const after = kit.read(created.file)
    expect(await app.post(POINT, change)).toMatchObject({ status: 400, body: { error: expect.stringMatching(/inzwischen geändert/) } })
    expect((await app.post(POINT, { ...change, punkt: { ...punkt, text: 'x'.repeat(1024 * 1024) } })).status).toBe(413)
    const projekt = kit.read('projekt.json')
    for (const wrong of [{ ...punkt, id: '9' }, { ...punkt, status: 'x' }, { ...punkt, mit: [] }, { ...punkt, ort: { punkt: [1, null] } }, null]) {
      expect((await app.post(POINT, { datei: null, fassung: null, punkt: wrong })).status).toBe(400)
    }
    expect((await app.post(POINT, { datei: '../projekt.json', fassung: null, punkt })).status).toBe(400)
    expect((await app.post(POINT, { datei: null, fassung: null, punkt }, { Origin: 'http://evil.example' })).status).toBe(403)
    expect(kit.read(created.file)).toBe(after)
    expect(kit.read('projekt.json')).toBe(projekt)
    expect(readdirSync(join(kit.root, 'punkte'))).toEqual(['001-frage.md'])
  })

  it('answers a wrong request with a message, never with a crash', async ({ app }) => {
    expect(await app.send('/api/staende?variante=x')).toEqual({ status: 400, body: { error: 'Die Variante „x“ gibt es nicht.' } })
    expect((await app.send('/api/staende')).status).toBe(400)
    expect((await app.send('/api/haus?variante=a&stand=HEAD')).status).toBe(400)
    for (const body of ['{', '[]', 'null', { variante: 1 }, { variante: 'a', name: 5 }, { variante: 'a', extra: 1 }]) {
      expect((await app.post(SAVE, body)).status).toBe(400)
    }
    expect((await app.post(RESTORE, { variante: 'a' })).status).toBe(400)
  })
})

describe.concurrent('protection of writing requests', () => {
  it.for<[string, Record<string, string | undefined>, number]>([
    ['a foreign page', { Origin: 'http://evil.example' }, 403],
    ['another port on this computer', { Origin: 'http://127.0.0.1:1' }, 403],
    ['a sandboxed page', { Origin: 'null' }, 403],
    ['no origin at all', { Origin: undefined }, 403],
    ['the other local name', { Origin: 'http://localhost' }, 403],
    ['a cross-site request', { 'Sec-Fetch-Site': 'cross-site' }, 403],
    ['a same-site request', { 'Sec-Fetch-Site': 'same-site' }, 403],
    ['a form', { 'Content-Type': 'text/plain' }, 415],
    ['a form with a disguised type', { 'Content-Type': 'text/plain; a=application/json' }, 415],
    ['a foreign host name', { Host: 'evil.example' }, 403],
  ])('refuses %s', async ([, change, expected], { kit, app }) => {
    const headers = Object.fromEntries(Object.entries({ ...app.own, ...change }).filter((e) => e[1] !== undefined)) as Record<string, string>
    const { status } = await app.send(SAVE, { method: 'POST', headers, body: '{"variante":"a","name":"x"}' })
    expect(status).toBe(expected)
    expect(kit.run('tag')).toBe('')
  })

  it('accepts localhost when the page was opened with that name', async ({ app }) => {
    const host = `localhost:${app.port}`
    expect((await app.post(SAVE, { variante: 'a' }, { Host: host, Origin: `http://${host}` })).status).toBe(200)
    expect((await app.post(SAVE, { variante: 'a' }, { Origin: `http://${host}` })).status).toBe(403)
  })

  it('accepts a body of exactly 64 KB and refuses a foreign page or a form before its body arrives', async ({ app }) => {
    const body = '{"variante":"x"}'
    expect((await app.post(SAVE, body.padEnd(64 * 1024))).body.error).toMatch(/„x“ gibt es nicht/)
    expect((await app.post(SAVE, body.padEnd(64 * 1024 + 1))).status).toBe(413)
    const early = (change: Record<string, string>) => new Promise((done, fail) => {
      const headers = { ...app.own, Host: `127.0.0.1:${app.port}`, 'Content-Length': '50', ...change }
      const call = request({ host: '127.0.0.1', port: app.port, path: SAVE, method: 'POST', headers }, (response) => {
        done(response.statusCode)
        call.destroy()
      })
      call.on('error', fail)
      call.flushHeaders()
    })
    expect(await early({ Origin: 'http://evil.example' })).toBe(403)
    expect(await early({ 'Content-Type': 'text/plain' })).toBe(415)
  })

  it('keeps details of an unexpected error out of the answer', async ({ app }) => {
    const spies = [vi.spyOn(app.states, 'list').mockRejectedValue(new Error('geheim')), vi.spyOn(console, 'error').mockImplementation(() => {})]
    const { status, body } = await app.send('/api/staende?variante=a')
    for (const spy of spies) spy.mockRestore()
    expect(status).toBe(500)
    expect(JSON.stringify(body)).not.toContain('geheim')
  })

  it('refuses a body that is too large', async ({ kit, app }) => {
    expect((await app.post(SAVE, { variante: 'a', name: 'x'.repeat(70_000) })).status).toBe(413)
    expect(kit.run('tag')).toBe('')
  })

  it('writes only by POST and only at the known addresses', async ({ kit, app }) => {
    for (const method of ['GET', 'PUT', 'DELETE', 'OPTIONS', 'PATCH']) {
      const { status } = await app.send(SAVE, { method, headers: app.own, body: method === 'GET' ? undefined : '{"variante":"a"}' })
      expect([404, 405]).toContain(status)
    }
    for (const path of ['/', '/api/stand', '/api/staende', '/api/push']) expect((await app.post(path, {})).status).toBe(405)
    expect(kit.run('status', '--porcelain')).toContain('??')
  })

  it('does not let foreign pages read states', async ({ app }) => {
    expect((await app.send('/api/staende?variante=a', { headers: { 'Sec-Fetch-Site': 'cross-site' } })).status).toBe(403)
  })
})

describe.concurrent('floor plans over HTTP', () => {
  const PLAN = '/api/plan?variante=a&massstab=100'
  const texts = async ({ pdf }: { pdf?: Buffer }) => (await readPdf(pdf!)).pages[0]!.texts
  it('says which state the drawing shows', async ({ kit, app }) => {
    const fresh = await app.send(PLAN)
    expect(fresh).toMatchObject({ status: 200, pdf: expect.any(Buffer) })
    expect(await texts(fresh)).toEqual(expect.arrayContaining(['Test, Variante a', 'Stand: nicht gespeicherter Arbeitsstand', '10,00']))

    const saved = await app.states.save('a', 'Erster')
    const label = expect.stringMatching(new RegExp(`^Stand: Erster, gespeichert am \\d\\d\\.\\d\\d\\.\\d{4}, \\d\\d:\\d\\d \\(${saved.commit.slice(0, 8)}\\)$`))
    expect(await texts(await app.send(PLAN))).toContainEqual(label)

    const wider = house('zwei')
    wider.geschosse[0]!.umriss = [[0, 0], [11, 0], [11, 8], [0, 8]]
    kit.write('varianten/a/haus.json', wider)
    expect(await texts(await app.send(PLAN))).toEqual(expect.arrayContaining(['Stand: nicht gespeicherter Arbeitsstand', '11,00']))
    const old = await texts(await app.send(`${PLAN}&stand=${saved.commit}`))
    expect(old).toContainEqual(label)
    expect(old).toContain('10,00')
    expect(old).not.toContain('11,00')
    // Nothing is written into the project.
    expect(kit.run('status', '--porcelain')).toBe('M varianten/a/haus.json')
  })
  it('draws in the scale asked for, or says why not', async ({ kit, app }) => {
    expect(await texts(await app.send('/api/plan?variante=a&massstab=50'))).toContain('Maßstab 1:50')
    const long = house('lang')
    long.geschosse[0]!.umriss = [[0, 0], [60, 0], [60, 8], [0, 8]]
    kit.write('varianten/a/haus.json', long)
    expect(await app.send(PLAN)).toMatchObject({ status: 400, body: { error: expect.stringMatching(/1:100 nicht auf A3/) } })
  })
  it('names the state of its own variant and the time it was saved', async ({ kit, app }) => {
    kit.addVariant('b')
    await app.store.reload()
    kit.run('add', 'varianten/a')
    execFileSync('git', ['-C', kit.root, 'commit', '-q', '-m', 'alt'], { env: { ...process.env, GIT_COMMITTER_DATE: '2020-02-03T12:00:00Z' } })
    const { commit } = await app.states.save('a', 'Erster')
    await app.states.save('b', 'Anderer')
    const label = (await texts(await app.send(PLAN))).find((t) => t.startsWith('Stand:'))
    expect(label).toMatch(new RegExp(`^Stand: Erster, gespeichert am 0[34]\\.02\\.2020, .*\\(${commit.slice(0, 8)}\\)$`))
  })
  it.for([[undefined, true], [true, true], [false, false]] as const)('marks the plan as the project says: vertraulich %s', async ([vertraulich, marked], { kit, app }) => {
    kit.write('projekt.json', { format: 1, name: 'Test', vertraulich, grundstueck: 'grundstueck.json' })
    await app.store.reload()
    expect((await texts(await app.send(PLAN))).includes('Vertraulich')).toBe(marked)
  })
  it('draws the file as unsaved when git ignores it', async ({ kit, app }) => {
    kit.write('.git/info/exclude', '/projekt.json\n/grundstueck.json\nhaus.json\n')
    kit.write('varianten/a/notiz.md', 'x')
    kit.run('add', 'varianten/a/notiz.md')
    kit.run('commit', '-q', '-m', 'Notiz')
    expect(await texts(await app.send(PLAN))).toEqual(expect.arrayContaining(['Stand: nicht gespeicherter Arbeitsstand', '10,00']))
  })
  it('refuses an invalid house instead of drawing the last valid one', async ({ kit, app }) => {
    kit.write('varianten/a/haus.json', '{')
    expect(await app.send(PLAN)).toMatchObject({ status: 400, body: { error: expect.stringMatching(/ungültig/) } })
  })
  it.for([
    ['/api/plan?massstab=100', /Anfrage/], ['/api/plan?variante=a', /Anfrage/], ['/api/plan?variante=a&massstab=1', /1:100 und 1:50/], ['/api/plan?variante=a&massstab=1e2', /1:100 und 1:50/],
    ['/api/plan?variante=..%2Fa&massstab=100', /Variante/], [`${PLAN}&stand=HEAD`, /Stand/], [`${PLAN}&stand=--all`, /Stand/], [`${PLAN}&stand=${'0'.repeat(40)}`, /Stand/],
  ] as const)('refuses %s', async ([path, message], { app }) => {
    expect(await app.send(path)).toMatchObject({ status: 400, body: { error: expect.stringMatching(message) } })
  })
  it('gives nothing to foreign pages', async ({ app }) => {
    expect((await app.send(PLAN, { headers: { 'Sec-Fetch-Site': 'cross-site' } })).status).toBe(403)
    expect((await app.send(PLAN, { headers: { Host: 'example.invalid' } })).status).toBe(403)
  })
  it('draws without git', async ({ kit, app }) => {
    rmSync(join(kit.root, '.git'), { recursive: true, force: true, maxRetries: 5 })
    expect(await texts(await app.send(PLAN))).toContain('Stand: nicht gespeicherter Arbeitsstand')
  })
})
