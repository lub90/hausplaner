import { beforeEach, expect, it, vi } from 'vitest'
import { houseSchema } from '../kern/schema.ts'
import { testHouse } from '../kern/testhouse.ts'
import type { SavedState } from '../server/states.ts'
import { api } from './api.ts'
import { houseOnScreen, statesPanel, type ViewedState } from './states.ts'
import { TestElement, testDocument } from './testdom.ts'
import { texts } from './texts.ts'

const house = (name: string) => houseSchema.parse({ ...testHouse(), name })
const state = (commit: string, ...names: string[]): SavedState => ({ commit, date: '2026-01-02T03:04:05Z', message: `Nachricht ${commit}`, names })

/** The panel in a page where variant a is chosen; the page redraws panels after every change of what is shown. */
function open() {
  const page = { variant: 'a' as string | null, viewed: null as ViewedState | null }
  const view = vi.fn((next: ViewedState | null) => {
    page.viewed = next
    void panel.refresh()
  })
  const panel = statesPanel(() => page.variant, () => page.viewed, view)
  const body = panel.body as unknown as TestElement
  const [name] = body.all('input')
  return { page, view, panel, body, name: name!, message: body.all('p').find((p) => p.attributes.get('role') === 'status')!, rows: () => body.all('li') }
}

const calls = {
  states: vi.spyOn(api, 'states'),
  house: vi.spyOn(api, 'house'),
  save: vi.spyOn(api, 'save'),
  restore: vi.spyOn(api, 'restore'),
}

beforeEach(() => {
  vi.stubGlobal('document', testDocument)
  for (const call of Object.values(calls)) call.mockReset()
  calls.states.mockImplementation(async (id) => ({ states: [state(`${id}2`), state(`${id}1`, 'Erster')], unsaved: false }))
  return () => vi.unstubAllGlobals()
})

it('draws the old house while one is viewed, else the current one of the chosen variant', () => {
  const variants = [{ id: 'a', house: house('jetzt a') }, { id: 'b', house: house('jetzt b') }]
  expect(houseOnScreen(variants, 'b', null)?.name).toBe('jetzt b')
  expect(houseOnScreen(variants, 'b', { variant: 'b', commit: 'b1', label: 'x', house: house('alt') })?.name).toBe('alt')
  expect(houseOnScreen(variants, 'c', null)).toBeNull()
  expect(houseOnScreen(undefined, null, null)).toBeNull()
})

it('lists states with their names, newest answer as it came, and says what is not saved', async () => {
  calls.states.mockResolvedValue({ states: [state('a2'), state('a1', 'Erster', 'Zweiter')], unsaved: true })
  const { panel, rows, body } = open()
  await panel.refresh()
  expect(rows().map((r) => r.all('strong')[0]!.textContent)).toEqual([texts.unnamed, 'Erster, Zweiter'])
  expect(body.all('p').find((p) => p.textContent === texts.unsaved)!.hidden).toBe(false)
  calls.states.mockResolvedValue({ states: [], unsaved: false })
  await panel.refresh()
  expect(rows().map((r) => r.textContent)).toEqual([texts.noStates])
  expect(body.all('p').find((p) => p.textContent === texts.unsaved)!.hidden).toBe(true)
})

it('shows an old state without writing, marks it and offers no saving meanwhile', async () => {
  calls.house.mockResolvedValue(house('alt'))
  const { panel, rows, view, body, name } = open()
  await panel.refresh()
  await rows()[1]!.button(texts.view).click()
  expect(calls.house).toHaveBeenCalledWith('a', 'a1')
  expect(view).toHaveBeenCalledWith({ variant: 'a', commit: 'a1', label: 'Erster', house: house('alt') })
  expect(rows().map((r) => r.className)).toEqual(['', 'current'])
  expect([body.button(texts.save).disabled, name.disabled]).toEqual([true, true])
  expect(calls.save).not.toHaveBeenCalled()
  expect(calls.restore).not.toHaveBeenCalled()
  view(null)
  await panel.refresh()
  expect([body.button(texts.save).disabled, name.disabled]).toEqual([false, false])
})

it('does not show an old house after another variant was chosen', async () => {
  const { page, panel, rows, view } = open()
  await panel.refresh()
  calls.house.mockImplementation(async () => {
    page.variant = 'b'
    return house('alt')
  })
  await rows()[1]!.button(texts.view).click()
  expect(view).not.toHaveBeenCalled()
})

it('returns to the current design after restoring, and says whether there is a backup', async () => {
  const { page, panel, rows, view, message } = open()
  page.viewed = { variant: 'a', commit: 'a1', label: 'Erster', house: house('alt') }
  await panel.refresh()
  calls.restore.mockResolvedValue({ changed: true, backup: 'abc' })
  await rows()[1]!.button(texts.restore).click()
  expect(calls.restore).toHaveBeenCalledWith('a', 'a1')
  expect(view).toHaveBeenCalledExactlyOnceWith(null)
  expect(message.textContent).toBe(texts.restored(true, true))
})

it('keeps the view and shows the message when restoring fails', async () => {
  const { panel, rows, view, message, body } = open()
  await panel.refresh()
  calls.restore.mockRejectedValue(new Error('Datei im Weg'))
  await rows()[0]!.button(texts.restore).click()
  expect(view).not.toHaveBeenCalled()
  expect(message.textContent).toBe('Datei im Weg')
  expect(message.classList.contains('error')).toBe(true)
  expect(body.attributes.has('inert')).toBe(false)
})

it('saves with the trimmed name, once, and empties the field', async () => {
  const { panel, body, name, message, rows } = open()
  await panel.refresh()
  name.value = ' Neu '
  let finish!: () => void
  calls.save.mockReturnValue(new Promise((done) => { finish = () => done({ created: true, commit: 'a3', name: 'Neu' }) }))
  const first = body.button(texts.save).click()
  await body.button(texts.save).click()
  expect(body.attributes.has('inert')).toBe(true)
  calls.states.mockResolvedValue({ states: [state('a3', 'Neu')], unsaved: false })
  finish()
  await first
  expect(rows().map((r) => r.all('strong')[0]!.textContent)).toEqual(['Neu'])
  expect(calls.save).toHaveBeenCalledExactlyOnceWith('a', 'Neu')
  expect(name.value).toBe('')
  expect(message.textContent).toBe(texts.saved(true, 'Neu'))
})

it('takes rows of another variant away at once, and ignores answers that come too late', async () => {
  const { page, panel, rows } = open()
  await panel.refresh()
  expect(rows()).toHaveLength(2)
  const answers: ((value: { states: SavedState[]; unsaved: boolean }) => void)[] = []
  calls.states.mockImplementation(() => new Promise((done) => answers.push(done)))
  page.variant = 'b'
  const slow = panel.refresh()
  expect(rows()).toEqual([])
  const fast = panel.refresh()
  answers[1]!({ states: [state('neu', 'neu')], unsaved: false })
  await fast
  answers[0]!({ states: [state('alt', 'alt')], unsaved: false })
  await slow
  expect(rows().map((r) => r.all('strong')[0]!.textContent)).toEqual(['neu'])
})

it('keeps a name that was refused, and takes the mark of the error away after the next success', async () => {
  const { panel, name, message, body } = open()
  await panel.refresh()
  name.value = 'Erster'
  calls.save.mockRejectedValueOnce(new Error('Den Namen gibt es schon.'))
  await body.button(texts.save).click()
  expect([name.value, message.textContent, message.classList.contains('error')]).toEqual(['Erster', 'Den Namen gibt es schon.', true])
  calls.save.mockResolvedValue({ created: true, commit: 'a3', name: 'Erster' })
  await body.button(texts.save).click()
  expect(message.classList.contains('error')).toBe(false)
})

it('saves with the enter key only', async () => {
  const { panel, name } = open()
  await panel.refresh()
  calls.save.mockResolvedValue({ created: true, commit: 'a3', name: null })
  const press = name.listeners.get('keydown')!
  press({ key: 'a' })
  expect(calls.save).not.toHaveBeenCalled()
  press({ key: 'Enter' })
  expect(calls.save).toHaveBeenCalledOnce()
})

it('shows why there is no list instead of old rows', async () => {
  calls.states.mockResolvedValueOnce({ states: [state('a1')], unsaved: true })
  const { panel, rows, body } = open()
  await panel.refresh()
  calls.states.mockRejectedValueOnce(new Error('kein Repository'))
  await panel.refresh()
  expect(rows().map((r) => [r.textContent, r.className])).toEqual([['kein Repository', 'error']])
  expect(body.all('p').find((p) => p.textContent === texts.unsaved)!.hidden).toBe(true)
})

it('ignores an error that comes after a newer answer', async () => {
  const { panel, rows } = open()
  let fail!: (error: Error) => void
  calls.states.mockReturnValueOnce(new Promise((_, no) => { fail = no }))
  const slow = panel.refresh()
  await panel.refresh()
  fail(new Error('zu spät'))
  await slow
  expect(rows()).toHaveLength(2)
})

it('marks no row while the same commit is viewed for another variant', async () => {
  const { page, panel, rows } = open()
  page.viewed = { variant: 'b', commit: 'a1', label: 'x', house: house('alt') }
  await panel.refresh()
  expect(rows().map((r) => r.className)).toEqual(['', ''])
})
