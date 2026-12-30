import { mkdirSync } from 'node:fs'
import type { AddressInfo } from 'node:net'
import { join } from 'node:path'
import { expect, vi } from 'vitest'
import { createAppServer, listen } from '../server/http.ts'
import { ProjectStore } from '../server/load.ts'
import { States } from '../server/states.ts'
import { house, it } from '../server/testproject.ts'
import { api } from './api.ts'

it('saves, lists, shows and restores through the real server', async ({ kit, onTestFinished }) => {
  const store = new ProjectStore(kit.root)
  await store.reload()
  const page = join(kit.base, 'dist')
  mkdirSync(page)
  const { server } = createAppServer(store, page, new States(store))
  await new Promise<void>((done) => listen(server, 0, done))
  const origin = `http://127.0.0.1:${(server.address() as AddressInfo).port}`
  const real = fetch
  // A browser adds the address and the origin of the page by itself.
  vi.stubGlobal('fetch', (path: string, options: RequestInit = {}) =>
    real(origin + path, { ...options, headers: { ...options.headers, ...(options.method === 'POST' && { Origin: origin }) } }))
  onTestFinished(() => {
    vi.unstubAllGlobals()
    server.closeAllConnections()
    server.close()
  })

  const saved = await api.save('a', 'Küche nach Süden')
  expect(saved).toMatchObject({ created: true, name: 'Küche-nach-Süden' })
  kit.write('varianten/a/haus.json', house('zwei'))
  expect(await api.states('a')).toMatchObject({ unsaved: true, states: [{ commit: saved.commit, names: ['Küche-nach-Süden'] }] })
  expect((await api.house('a', saved.commit)).name).toBe('eins')
  expect(JSON.parse(kit.read('varianten/a/haus.json')).name).toBe('zwei')
  expect(await api.restore('a', saved.commit)).toEqual({ changed: true, backup: expect.any(String) })
  expect(JSON.parse(kit.read('varianten/a/haus.json')).name).toBe('eins')
})
