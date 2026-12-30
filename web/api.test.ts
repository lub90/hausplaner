import { afterEach, expect, it, vi } from 'vitest'
import { api } from './api.ts'

const answer = (body: string, status = 200) => {
  const fetch = vi.fn(async (_path: string, _options?: RequestInit) => new Response(body, { status }))
  vi.stubGlobal('fetch', fetch)
  return fetch
}
afterEach(() => vi.unstubAllGlobals())

it('passes on the message of the program', async () => {
  answer('{"error":"Den Namen gibt es schon."}', 400)
  await expect(api.save('a', 'x')).rejects.toThrow('Den Namen gibt es schon.')
})
it('names the status when the answer holds no message', async () => {
  answer('Refused', 403)
  await expect(api.states('a')).rejects.toThrow(/403/)
})
it('says when the program is gone', async () => {
  vi.stubGlobal('fetch', async () => { throw new TypeError('failed') })
  await expect(api.states('a')).rejects.toThrow(/unterbrochen/)
})
it('escapes the variant and leaves out an empty name', async () => {
  const fetch = answer('{}')
  await api.states('a&b=c')
  expect(fetch.mock.calls[0]![0]).toBe('/api/staende?variante=a%26b%3Dc')
  await api.save('a', '')
  expect(fetch.mock.calls[1]![1]!.body).toBe('{"variante":"a"}')
})
