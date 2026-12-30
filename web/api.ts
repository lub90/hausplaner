import type { House } from '../kern/schema.ts'
import type { PointInput } from '../server/points.ts'
import type { RestoreResult, SavedState, SaveResult } from '../server/states.ts'
import { texts } from './texts.ts'

/** Sends a request; an Error carries the message for the user. */
async function call<T>(path: string, body?: unknown): Promise<T> {
  let response: Response
  try {
    response = await fetch(path, body === undefined ? {} : { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })
  } catch {
    throw new Error(texts.disconnected)
  }
  const answer = (await response.json().catch(() => null)) as (T & { error?: string }) | null
  if (!response.ok || answer === null) throw new Error(answer?.error ?? texts.refused(response.status))
  return answer
}

/** Fetches a file; an Error carries the message for the user. */
async function download(path: string): Promise<Blob> {
  const response = await fetch(path).catch(() => {
    throw new Error(texts.disconnected)
  })
  if (response.ok) return response.blob()
  const answer = (await response.json().catch(() => null)) as { error?: string } | null
  throw new Error(answer?.error ?? texts.refused(response.status))
}

const query = (values: Record<string, string>) => new URLSearchParams(values).toString()

export const api = {
  states: (variante: string) => call<{ states: SavedState[]; unsaved: boolean }>(`/api/staende?${query({ variante })}`),
  house: (variante: string, stand: string) => call<House>(`/api/haus?${query({ variante, stand })}`),
  plan: (variante: string, massstab: string, stand: string | null) => download(`/api/plan?${query({ variante, massstab, ...(stand && { stand }) })}`),
  save: (variante: string, name: string) => call<SaveResult>('/api/staende/speichern', { variante, ...(name && { name }) }),
  savePoint: (datei: string | null, fassung: string | null, punkt: PointInput) =>
    call<{ file: string; id: string }>('/api/punkte/speichern', { datei, fassung, punkt }),
  restore: (variante: string, stand: string) => call<RestoreResult>('/api/staende/wiederherstellen', { variante, stand }),
}
