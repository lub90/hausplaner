import type { IncomingMessage } from 'node:http'
import { z } from 'zod'
import { UserError } from './git.ts'
import { createPlan } from './plan.ts'
import { PointWriter, pointInput } from './points.ts'
import type { ProjectStore } from './load.ts'
import type { States } from './states.ts'
import { texts } from './texts.ts'

const MAX_BODY = 64 * 1024
/** A point's text may be longer than names and ids. */
const MAX_BODIES: Record<string, number> = { '/api/punkte/speichern': 1024 * 1024 }

/** What the interface offers besides the model itself. Keys are paths. */
export interface Routes {
  /** Answers that are a PDF. */
  pdf: Record<string, (query: URLSearchParams) => Promise<Buffer>>
  read: Record<string, (query: URLSearchParams) => Promise<unknown>>
  write: Record<string, (body: unknown) => Promise<unknown>>
}

function parse<T>(schema: z.ZodType<T>, value: unknown): T {
  const result = schema.safeParse(value)
  if (!result.success) throw new UserError(texts.badRequest)
  return result.data
}

const required = (query: URLSearchParams, name: string) => {
  const value = query.get(name)
  if (!value) throw new UserError(texts.badRequest)
  return value
}

const saveBody = z.strictObject({ variante: z.string(), name: z.string().optional() })
const restoreBody = z.strictObject({ variante: z.string(), stand: z.string() })

const pointBody = z.strictObject({ datei: z.string().nullable(), fassung: z.string().nullable(), punkt: pointInput })

export function createRoutes(store: ProjectStore, states: States): Routes {
  const points = new PointWriter(store)
  return {
    pdf: {
      '/api/plan': (query) => createPlan(store, states, required(query, 'variante'), query.get('stand'), required(query, 'massstab')),
    },
    read: {
      '/api/staende': (query) => states.list(required(query, 'variante')),
      '/api/haus': (query) => states.house(required(query, 'variante'), required(query, 'stand')),
    },
    write: {
      '/api/staende/speichern': async (body) => {
        const { variante, name } = parse(saveBody, body)
        return states.save(variante, name)
      },
      '/api/staende/wiederherstellen': async (body) => {
        const { variante, stand } = parse(restoreBody, body)
        return states.restore(variante, stand)
      },
      '/api/punkte/speichern': async (body) => {
        const { datei, fassung, punkt } = parse(pointBody, body)
        const saved = await points.save(datei, fassung, punkt)
        // The page asks for the new state right after the answer.
        await store.reload()
        return saved
      },
    },
  }
}

/**
 * Status to refuse a writing request with, or null. A page from elsewhere can send requests here, but its browser
 * always names the origin, and it may not send JSON without asking first, which this server never allows.
 */
export function refuseWrite(request: IncomingMessage): number | null {
  if (request.headers.origin !== `http://${request.headers.host}`) return 403
  const type = request.headers['content-type']?.split(';')[0]!.trim().toLowerCase()
  return type === 'application/json' ? null : 415
}

export class TooLarge extends UserError {}

/** The JSON body of a request to `path`. */
export async function readBody(request: IncomingMessage, path: string): Promise<unknown> {
  const max = MAX_BODIES[path] ?? MAX_BODY
  const parts: Buffer[] = []
  let size = 0
  for await (const part of request.iterator({ destroyOnReturn: false }) as AsyncIterable<Buffer>) {
    if ((size += part.length) > max) throw new TooLarge(texts.requestTooLarge)
    parts.push(part)
  }
  try {
    return JSON.parse(Buffer.concat(parts).toString('utf8'))
  } catch {
    throw new UserError(texts.badRequest)
  }
}
