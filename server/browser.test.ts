import { mkdtempSync, readdirSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { Browser, findBrowser } from './browser.ts'

let base: string
beforeEach(() => void (base = realpathSync(mkdtempSync(join(tmpdir(), 'haus browser ')))))
afterEach(() => rmSync(base, { recursive: true, force: true, maxRetries: 5 }))

/** Stands in for a browser at the other end of the pipe. `answer` gets every request and returns what to write. */
function pretend(answer: string, patience = 10_000) {
  const script = join(base, 'fake.mjs')
  writeFileSync(
    script,
    `import { createReadStream, createWriteStream, existsSync, writeFileSync } from 'node:fs'
    const profile = process.argv.find((a) => a.startsWith('--user-data-dir=')).slice(16)
    writeFileSync(${JSON.stringify(join(base, 'args.json'))}, JSON.stringify(process.argv.slice(2)))
    writeFileSync(profile + '/history', 'x')
    const out = createWriteStream(null, { fd: 4 })
    const write = (value) => out.write(JSON.stringify(value) + '\\0')
    const answer = ${answer}
    let text = ''
    createReadStream(null, { fd: 3, encoding: 'utf8' }).on('data', (part) => {
      const all = (text + part).split('\\0')
      text = all.pop()
      for (const one of all) {
        const request = JSON.parse(one)
        if (request.method === 'Browser.close') write({ id: request.id, result: {} }), setTimeout(() => process.exit(), 20)
        else if (request.method === 'Target.createTarget') write({ id: request.id, result: { targetId: 't' } })
        else if (request.method === 'Target.attachToTarget') write({ id: request.id, result: { sessionId: 's' } })
        else answer(request, write, out)
      }
    })`,
  )
  return new Browser(process.execPath, [script], patience)
}
const profile = async () => {
  const args = JSON.parse((await import('node:fs')).readFileSync(join(base, 'args.json'), 'utf8')) as string[]
  return { args, folder: args.find((a) => a.startsWith('--user-data-dir='))!.slice(16) }
}

describe('steering', () => {
  it('opens a page and gets values and pictures', async () => {
    const browser = pretend(`({ id, method, params, sessionId }, write) =>
      write({ id, result: method === 'Page.captureScreenshot' ? { data: Buffer.from('bild').toString('base64') } : { result: { value: [params.expression, sessionId] } } })`)
    await browser.open('http://127.0.0.1:1/')
    expect(await browser.evaluate('1 + 1')).toEqual(['1 + 1', 's'])
    expect((await browser.picture()).toString()).toBe('bild')
    await browser.close()
  })

  it('understands answers in pieces, several at once, out of order and mixed with events', async () => {
    const browser = pretend(`(() => { const kept = []; return ({ id, params }, write, out) => {
      kept.push({ id, result: { result: { value: params.expression + 'ü' } } })
      if (kept.length < 2) return
      const all = Buffer.from(JSON.stringify({ method: 'event', params: {} }) + '\\0' + kept.reverse().map((k) => JSON.stringify(k) + '\\0').join(''))
      let i = 0
      const next = () => { if (i < all.length) { out.write(all.subarray(i, i += 7)); setTimeout(next, 1) } }
      next()
    } })()`)
    await browser.open('x')
    expect(await Promise.all([browser.evaluate('a'), browser.evaluate('b')])).toEqual(['aü', 'bü'])
    await browser.close()
  })

  it('passes on errors of the page and of the browser', async () => {
    const browser = pretend(`({ id, params }, write) => write(params.expression === 'page' ? { id, result: { result: {}, exceptionDetails: { text: 'kaputt' } } } : { id, error: { message: 'unbekannt' } })`)
    await browser.open('x')
    await expect(browser.evaluate('page')).rejects.toThrow('Der Browser meldet: kaputt')
    await expect(browser.evaluate('browser')).rejects.toThrow('Der Browser meldet: unbekannt')
    await browser.close()
  })

  it('does not wait forever', async () => {
    const browser = pretend('() => {}', 1500)
    await browser.open('x')
    await expect(browser.evaluate('x')).rejects.toThrow('antwortet nicht')
    await browser.close()
  })

  it('notices when the browser ends or does not start', async () => {
    const browser = pretend('() => process.exit(1)')
    await browser.open('x')
    await expect(browser.evaluate('x')).rejects.toThrow('unerwartet beendet')
    await expect(browser.evaluate('x')).rejects.toThrow('unerwartet beendet')
    await browser.close()
    const none = new Browser(join(base, 'gibtsnicht.exe'))
    await expect(none.open('x')).rejects.toThrow('unerwartet beendet')
    await none.close()
  })
})

it('uses a pipe, a profile of its own and this computer only, and leaves nothing behind', async () => {
  const browser = pretend('() => {}')
  await browser.open('x')
  const { args, folder } = await profile()
  expect(args).toContain('--remote-debugging-pipe')
  expect(args.join(' ')).not.toMatch(/remote-debugging-port|no-sandbox|disable-web-security/)
  expect(args).toContain('--host-resolver-rules=MAP * ~NOTFOUND , EXCLUDE 127.0.0.1')
  expect(readdirSync(folder)).toEqual(['history'])
  await browser.close()
  expect(() => readdirSync(folder)).toThrow(/ENOENT/)
})

it('finds an installed browser, the one of the user first', () => {
  const own = join(base, 'mein browser')
  writeFileSync(own, '')
  writeFileSync(join(base, 'chromium'), '')
  expect(findBrowser({ HAUSPLANER_BROWSER: own }, 'linux')).toBe(own)
  expect(findBrowser({ HAUSPLANER_BROWSER: join(base, 'fehlt'), PATH: base }, 'linux')).toBeNull()
  expect(findBrowser({ PATH: base }, 'linux')).toBe(join(base, 'chromium'))
  expect(findBrowser({ PATH: join(base, 'leer') }, 'linux')).toBeNull()
})
