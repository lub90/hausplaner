import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import type { AppState, StoredPoint } from '../server/load.ts'
import { pointsPanel } from './points.ts'
import { TestElement, testDocument } from './testdom.ts'

beforeEach(() => {
  vi.stubGlobal('document', testDocument)
  vi.stubGlobal('Option', class extends TestElement {
    constructor(text: string, value = text) {
      super('option')
      this.textContent = text
      this.value = value
    }
  })
})
afterEach(() => vi.unstubAllGlobals())

const point = (id: string, change: Partial<StoredPoint> = {}): StoredPoint => ({
  id, titel: `Titel ${id}`, status: 'offen', mit: ['ich'], prioritaet: 'mittel', regeln: [], varianten: [], ort: { bauteil: 'weg' }, angelegt: '2026-01-01', text: '',
  file: `punkte/${id}.md`, revision: 'r', current: true, ...change,
})
function setUp(points: StoredPoint[], has = false) {
  const app = {
    state: () => ({ points }) as unknown as AppState, variant: () => 'a', here: () => null, visit: () => true, reload: async () => {}, pin: vi.fn(), has: () => has,
  }
  const panel = pointsPanel(app)
  // Nothing is chosen in the lists of a test page: every point is shown.
  panel.refresh()
  const body = panel.body as unknown as TestElement
  return { app, panel, body, entry: (id: string) => body.all('li').find((li) => li.textContent.includes(`Titel ${id}`))! }
}
const LOST = /gibt es in der gezeigten Variante nicht mehr/

it('says when the element of a note is gone, but only for variants it belongs to', () => {
  const { entry } = setUp([point('1'), point('2', { varianten: ['a'] }), point('3', { varianten: ['b'] }), point('4', { ort: null })])
  expect(['1', '2', '3', '4'].map((id) => LOST.test(entry(id).textContent))).toEqual([true, true, false, false])
  expect(LOST.test(setUp([point('1')], true).body.textContent)).toBe(false)
})
it('offers to pin a point, unless its file is faulty', () => {
  const { app, entry } = setUp([point('1'), point('2', { current: false })])
  entry('1').button('Im 3D anheften').click()
  expect(app.pin.mock.calls).toEqual([[expect.objectContaining({ id: '1' })]])
  expect(entry('2').button('Im 3D anheften').disabled).toBe(true)
})
it('keeps a form that is open when another note asks for it', () => {
  const [one, two] = [point('1'), point('2')]
  const { panel, body } = setUp([one, two])
  panel.edit(one)
  body.all('textarea')[0]!.value = 'angefangen'
  panel.edit(two)
  expect(body.all('textarea').map((t) => t.value)).toEqual(['angefangen'])
  expect(body.textContent).toContain('Punkt 1')
  expect(body.textContent).toContain('Es wird gerade ein anderer Punkt bearbeitet')
})
