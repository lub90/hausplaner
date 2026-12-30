import { readFile } from 'node:fs/promises'
import { createServer, type Server, type ServerResponse } from 'node:http'
import { extname, join, sep } from 'node:path'
import type { AddressInfo } from 'node:net'
import type { ProjectStore } from './load.ts'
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

/** Read-only: the built page, the validated model and a stream of change notices. */
export function createAppServer(store: ProjectStore, pageDir: string): AppServer {
  const listeners = new Set<ServerResponse>()

  const server = createServer(async (request, response) => {
    const send = (status: number, type: string, body: string | Buffer) => {
      response.writeHead(status, { ...HEADERS, 'Content-Type': type }).end(body)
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
    if (request.method !== 'GET') return fail(405, 'Method not allowed')

    const [path = '/', query] = (request.url ?? '/').split('?')
    if (path === '/api/stand') return send(200, 'application/json; charset=utf-8', JSON.stringify(store.state))
    if (path === '/api/bild') {
      const image = await store.image(new URLSearchParams(query).get('id') ?? '')
      return image ? send(200, image.type, image.data) : fail(404, 'Not found')
    }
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
