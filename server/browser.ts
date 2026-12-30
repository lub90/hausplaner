import { spawn, type ChildProcess } from 'node:child_process'
import { existsSync, mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { delimiter, join } from 'node:path'
import type { Readable, Writable } from 'node:stream'
import { texts } from './texts.ts'

// Steers an installed Edge or Chrome without a window through a pipe (Chrome DevTools Protocol). Unlike a debugging port,
// no other program can join in.

const PATIENCE = 30_000
const ENDING = 5_000

/** The browser of this computer; HAUSPLANER_BROWSER goes first. */
export function findBrowser(env = process.env, platform = process.platform): string | null {
  if (env.HAUSPLANER_BROWSER) return existsSync(env.HAUSPLANER_BROWSER) ? env.HAUSPLANER_BROWSER : null
  const folders = platform === 'win32' ? [env['ProgramFiles(x86)'], env.ProgramFiles, env.LOCALAPPDATA] : platform === 'darwin' ? ['/Applications'] : (env.PATH ?? '').split(delimiter)
  const names =
    platform === 'win32'
      ? ['Microsoft/Edge/Application/msedge.exe', 'Google/Chrome/Application/chrome.exe']
      : platform === 'darwin'
        ? ['Google Chrome.app/Contents/MacOS/Google Chrome', 'Microsoft Edge.app/Contents/MacOS/Microsoft Edge', 'Chromium.app/Contents/MacOS/Chromium']
        : ['google-chrome', 'google-chrome-stable', 'chromium', 'chromium-browser', 'microsoft-edge']
  return names.flatMap((name) => folders.filter(Boolean).map((folder) => join(folder!, name))).find((path) => existsSync(path)) ?? null
}

const flags = (profile: string) => [
  '--headless=new',
  '--remote-debugging-pipe',
  `--user-data-dir=${profile}`,
  '--no-first-run',
  '--no-default-browser-check',
  '--disable-extensions',
  '--disable-sync',
  '--disable-background-networking',
  '--disable-component-update',
  '--disable-breakpad',
  // The page needs this computer only; nothing else is reachable.
  '--host-resolver-rules=MAP * ~NOTFOUND , EXCLUDE 127.0.0.1',
  '--no-proxy-server',
  '--window-size=1280,800',
  '--hide-scrollbars',
  // 3D also without a graphics card.
  '--enable-unsafe-swiftshader',
]

interface Answer {
  id?: number
  result?: Record<string, any>
  error?: { message: string }
}

export class Browser {
  readonly #process: ChildProcess
  readonly #profile: string
  readonly #waiting = new Map<number, { done(answer: Answer): void; fail(error: Error): void }>()
  readonly #patience: number
  readonly #ended: Promise<void>
  #over = false
  #last = 0
  #session: string | undefined

  /** `first`: arguments before the browser's own. */
  constructor(program: string, first: string[] = [], patience = PATIENCE) {
    this.#patience = patience
    this.#profile = mkdtempSync(join(tmpdir(), 'hausplaner-browser-'))
    try {
      this.#process = spawn(program, [...first, ...flags(this.#profile)], { stdio: ['ignore', 'ignore', 'ignore', 'pipe', 'pipe'], windowsHide: true })
    } catch (error) {
      // Not a program at all: Windows says so at once.
      this.#forget()
      throw new Error(texts.browserNoStart((error as Error).message))
    }
    this.#ended = new Promise((done) => {
      const end = () => {
        this.#over = true
        for (const { fail } of this.#waiting.values()) fail(new Error(texts.browserEnded))
        this.#waiting.clear()
        done()
      }
      this.#process.once('exit', end)
      this.#process.once('error', end)
    })
    // Writing to a browser that is gone; its end is reported above.
    this.#input.on('error', () => {})
    const parts: string[] = []
    ;(this.#process.stdio[4] as Readable).setEncoding('utf8').on('data', (text: string) => {
      const [head, ...rest] = text.split('\0')
      parts.push(head!)
      for (const next of rest) {
        this.#receive(parts.splice(0).join(''))
        parts.push(next)
      }
    })
  }

  get #input() {
    return this.#process.stdio[3] as Writable
  }

  #receive(message: string) {
    const answer = JSON.parse(message) as Answer
    if (answer.id === undefined) return
    this.#waiting.get(answer.id)?.done(answer)
    this.#waiting.delete(answer.id)
  }

  #call(method: string, params: object = {}, sessionId = this.#session): Promise<Record<string, any>> {
    if (this.#over) return Promise.reject(new Error(texts.browserEnded))
    const id = ++this.#last
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.#waiting.delete(id)
        reject(new Error(texts.browserSlow(method)))
      }, this.#patience)
      const fail = (error: Error) => {
        clearTimeout(timer)
        reject(error)
      }
      this.#waiting.set(id, {
        done: ({ result, error }) => {
          if (error) return fail(new Error(texts.browserError(error.message)))
          clearTimeout(timer)
          resolve(result ?? {})
        },
        fail,
      })
      this.#input.write(`${JSON.stringify({ id, method, params, ...(sessionId && { sessionId }) })}\0`)
    })
  }

  async open(url: string) {
    const { targetId } = await this.#call('Target.createTarget', { url })
    this.#session = (await this.#call('Target.attachToTarget', { targetId, flatten: true })).sessionId as string
  }

  /** Value of an expression in the page; waits for promises. */
  async evaluate<T>(expression: string): Promise<T> {
    const { result, exceptionDetails } = await this.#call('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true })
    if (exceptionDetails) throw new Error(texts.browserError(exceptionDetails.exception?.description ?? exceptionDetails.text))
    return result.value as T
  }

  async picture(): Promise<Buffer> {
    return Buffer.from((await this.#call('Page.captureScreenshot', { format: 'png' })).data, 'base64')
  }

  /** Ends the browser and removes everything it stored. */
  async close() {
    const timer = setTimeout(() => this.#process.kill(), ENDING)
    if (!this.#over) await this.#call('Browser.close', {}, '').catch(() => this.#process.kill())
    await this.#ended
    clearTimeout(timer)
    // Helpers of the browser may hold files for a moment longer.
    this.#forget()
  }

  /** The same at once, for a program that is about to end. Returns the profile if it could not be removed. */
  abandon(): string | null {
    this.#process.kill()
    try {
      this.#forget()
      return null
    } catch {
      // Still held by the ending browser.
      return this.#profile
    }
  }

  #forget() {
    rmSync(this.#profile, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 })
  }
}
