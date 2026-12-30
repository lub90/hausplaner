import { mkdirSync, readdirSync, writeFileSync } from 'node:fs'
import { request } from 'node:http'
import type { AddressInfo } from 'node:net'
import { join } from 'node:path'
import { describe, expect, vi } from 'vitest'
import { createAppServer, listen } from './http.ts'
import { ProjectStore } from './load.ts'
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
    new Promise<{ status: number; body: any }>((done, fail) => {
      const call = request({ agent: false, host: '127.0.0.1', port, path, method, headers: { Host: `127.0.0.1:${port}`, 'Content-Length': String(Buffer.byteLength(body ?? '')), ...headers } }, (response) => {
        let text = ''
        response.on('data', (part) => (text += part)).on('end', () => {
          const json = response.headers['content-type']?.startsWith('application/json')
          done({ status: response.statusCode!, body: json ? JSON.parse(text) : text })
        })
      })
      call.on('error', fail)
      call.end(body)
    })
  const own = { Origin: `http://127.0.0.1:${port}`, 'Content-Type': 'application/json' }
  const post = (path: string, data: unknown, headers: Record<string, string> = {}) =>
    send(path, { method: 'POST', headers: { ...own, ...headers }, body: typeof data === 'string' ? data : JSON.stringify(data) })
  return { server, states, port, own, send, post }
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
  it.for<[string, Record<string, string | undefined>]>([
    ['a foreign page', { Origin: 'http://evil.example' }],
    ['another port on this computer', { Origin: 'http://127.0.0.1:1' }],
    ['a sandboxed page', { Origin: 'null' }],
    ['no origin at all', { Origin: undefined }],
    ['the other local name', { Origin: 'http://localhost' }],
    ['a cross-site request', { 'Sec-Fetch-Site': 'cross-site' }],
    ['a same-site request', { 'Sec-Fetch-Site': 'same-site' }],
    ['a form', { 'Content-Type': 'text/plain' }],
    ['a form with a disguised type', { 'Content-Type': 'text/plain; a=application/json' }],
    ['a foreign host name', { Host: 'evil.example' }],
  ])('refuses %s', async ([, change], { kit, app }) => {
    const headers = Object.fromEntries(Object.entries({ ...app.own, ...change }).filter((e) => e[1] !== undefined)) as Record<string, string>
    const { status } = await app.send(SAVE, { method: 'POST', headers, body: '{"variante":"a","name":"x"}' })
    expect([403, 415]).toContain(status)
    expect(kit.run('tag')).toBe('')
  })

  it('accepts localhost when the page was opened with that name', async ({ app }) => {
    const host = `localhost:${app.port}`
    expect((await app.post(SAVE, { variante: 'a' }, { Host: host, Origin: `http://${host}` })).status).toBe(200)
    expect((await app.post(SAVE, { variante: 'a' }, { Origin: `http://${host}` })).status).toBe(403)
  })

  it('accepts a body of exactly 64 KB and answers a foreign page before its body arrives', async ({ app }) => {
    const body = '{"variante":"x"}'
    expect((await app.post(SAVE, body.padEnd(64 * 1024))).body.error).toMatch(/„x“ gibt es nicht/)
    expect((await app.post(SAVE, body.padEnd(64 * 1024 + 1))).status).toBe(413)
    const status = await new Promise((done, fail) => {
      const headers = { ...app.own, Host: `127.0.0.1:${app.port}`, Origin: 'http://evil.example', 'Content-Length': '50' }
      const call = request({ host: '127.0.0.1', port: app.port, path: SAVE, method: 'POST', headers }, (response) => {
        done(response.statusCode)
        call.destroy()
      })
      call.on('error', fail)
      call.flushHeaders()
    })
    expect(status).toBe(403)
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
