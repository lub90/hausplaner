import { execFile } from 'node:child_process'
import { readdirSync, readFileSync } from 'node:fs'
import { createServer } from 'node:http'
import type { AddressInfo } from 'node:net'
import { join } from 'node:path'
import { promisify } from 'node:util'
import { describe, expect, vi } from 'vitest'
import { Browser, findBrowser } from './browser.ts'
import { it } from './testproject.ts'

// With the installed browser and the built page (npx vite build). Only on request: HAUSPLANER_E2E=1 npx vitest run server/browser.e2e.test.ts

describe.runIf(process.env.HAUSPLANER_E2E)('with a real browser', () => {
  const program = findBrowser()
  it('has one', () => expect(program).not.toBeNull())

  it('takes a picture of the page', async ({ kit }) => {
    const folder = join(kit.base, 'bilder')
    const args = [join(import.meta.dirname, 'picture-command.ts'), '--projekt', kit.root, '--ansicht', 'aussen=sued', '--ordner', folder, '--warten', '0']
    const env = { ...process.env, TEMP: kit.base, TMP: kit.base, TMPDIR: kit.base }
    const { stdout } = await promisify(execFile)(process.execPath, args, { env })
    expect(readdirSync(kit.base).filter((name) => name.startsWith('hausplaner-'))).toEqual([])
    expect(stdout).toContain('01-sued.png')
    const image = readFileSync(join(folder, '01-sued.png'))
    expect(image.subarray(1, 4).toString()).toBe('PNG')
    // An empty page is far smaller.
    expect(image.length).toBeGreaterThan(20_000)
  })

  it('reaches this computer only by 127.0.0.1', async () => {
    const asked: string[] = []
    const server = createServer((request, response) => {
      asked.push(request.headers.host!)
      response.setHeader('Access-Control-Allow-Origin', '*').end('da')
    })
    await new Promise<void>((done) => server.listen(0, done))
    const { port } = server.address() as AddressInfo
    const browser = new Browser(program!)
    try {
      await browser.open(`http://127.0.0.1:${port}/`)
      // A new page is empty for a moment.
      await vi.waitUntil(() => browser.evaluate<boolean>(`location.port === '${port}' && document.readyState === 'complete'`), 10_000)
      const reach = (host: string) => browser.evaluate<string>(`fetch('http://${host}:${port}/x').then((r) => r.text(), () => 'nein')`)
      expect([await reach('127.0.0.1'), await reach('localhost'), await reach('127.0.0.2'), await reach('example.com')]).toEqual(['da', 'nein', 'nein', 'nein'])
      expect(new Set(asked)).toEqual(new Set([`127.0.0.1:${port}`]))
    } finally {
      await browser.close()
      server.close()
    }
  })
})
