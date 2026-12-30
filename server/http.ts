import { readFile } from 'node:fs/promises'
import { createServer, type Server, type ServerResponse } from 'node:http'
import { extname, join, sep } from 'node:path'
import type { AddressInfo } from 'node:net'
import { UserError } from './git.ts'
import type { ProjectStore } from './load.ts'
import { createRoutes, readBody, refuseWrite, TooLarge } from './requests.ts'
import type { States } from './states.ts'
import { texts } from './texts.ts'

const TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml',
}

const HEADERS = {
  'Cache-Control': 'no-store',
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'no-referrer',
  'Cross-Origin-Resource-Policy': 'same-origin',
  'Content-Security-Policy':
    "default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self' data: blob:; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'",
}

/** Only this computer can connect. */
export function listen(server: Server, port: number, ready: () => void) {
  server.listen(port, '127.0.0.1', ready)
}

export interface AppServer {
  server: Server
  /** Tells all open pages that there is a new state. */
  announce(): void
}

/** The built page, the validated model, a stream of change notices and the few requests of `createRoutes`. */
export function createAppServer(store: ProjectStore, pageDir: string, states: States): AppServer {
  const routes = createRoutes(store, states)
  const listeners = new Set<ServerResponse>()

  const server = createServer(async (request, response) => {
    const send = (status: number, type: string, body: string | Buffer) => {
      response.writeHead(status, { ...HEADERS, 'Content-Type': type }).end(body)
    }
    const sendJson = (status: number, value: unknown) => send(status, 'application/json; charset=utf-8', JSON.stringify(value))
    const answer = async (task: () => Promise<unknown>) => {
      try {
        const result = await task()
        if (Buffer.isBuffer(result)) send(200, 'application/pdf', result)
        else sendJson(200, result)
      } catch (error) {
        if (error instanceof UserError) return sendJson(error instanceof TooLarge ? 413 : 400, { error: error.message })
        console.error(error)
        sendJson(500, { error: texts.unexpected })
      }
    }
    const fail = (status: number, text: string) => send(status, 'text/plain; charset=utf-8', text)

    // A foreign name that resolves to 127.0.0.1 must not read the project (DNS rebinding).
    const port = (server.address() as AddressInfo | null)?.port
    if (request.headers.host !== `127.0.0.1:${port}` && request.headers.host !== `localhost:${port}`) {
      return fail(403, 'Forbidden')
    }
    // Other pages could not read an answer anyway; this also keeps them from opening event streams.
    const site = request.headers['sec-fetch-site']
    if (site !== undefined && site !== 'same-origin' && site !== 'none' && request.url?.startsWith('/api/')) {
      return fail(403, 'Forbidden')
    }
    const [path = '/', query] = (request.url ?? '/').split('?')
    if (request.method === 'POST' && Object.hasOwn(routes.write, path)) {
      const refused = refuseWrite(request)
      if (refused) return fail(refused, 'Refused')
      return answer(async () => routes.write[path]!(await readBody(request, path)))
    }
    if (request.method !== 'GET') return fail(405, 'Method not allowed')

    if (path === '/api/stand') return sendJson(200, store.state)
    if (path === '/api/bild') {
      const image = await store.image(new URLSearchParams(query).get('id') ?? '')
      return image ? send(200, image.type, image.data) : fail(404, 'Not found')
    }
    if (Object.hasOwn(routes.read, path)) return answer(() => routes.read[path]!(new URLSearchParams(query)))
    if (Object.hasOwn(routes.pdf, path)) return answer(() => routes.pdf[path]!(new URLSearchParams(query)))
    if (path === '/api/ereignisse') {
      response.writeHead(200, { ...HEADERS, 'Content-Type': 'text/event-stream' })
      response.write(`retry: 1000\ndata: ${store.state.version}\n\n`)
      listeners.add(response)
      response.on('close', () => listeners.delete(response))
      return
    }

    let file: string
    try {
      file = join(pageDir, decodeURIComponent(path === '/' ? '/index.html' : path))
    } catch {
      return fail(400, 'Bad request')
    }
    if (!file.startsWith(pageDir + sep) || file.includes('\0')) return fail(404, 'Not found')
    try {
      send(200, TYPES[extname(file)] ?? 'application/octet-stream', await readFile(file))
    } catch {
      fail(404, path === '/' ? texts.notBuilt : 'Not found')
    }
  })

  return {
    server,
    announce() {
      for (const listener of listeners) listener.write(`data: ${store.state.version}\n\n`)
    },
  }
}
