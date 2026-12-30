import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { StoredPoint } from '../server/load.ts'
import type { PointInput } from '../server/points.ts'
import { NoteCard } from './notecard.ts'
import { TestElement, testDocument } from './testdom.ts'

beforeEach(() => vi.stubGlobal('document', testDocument))
afterEach(() => vi.unstubAllGlobals())

const stored: StoredPoint = {
  id: '004', titel: 'Steckdose <b>fehlt</b>', status: 'offen', mit: ['elektriker', 'architekt'], prioritaet: 'hoch', regeln: ['r1'], varianten: ['a', 'b'],
  ort: { bauteil: 'eg-s', stelle: [1, 0.15, 0.3] }, angelegt: '2026-01-01', text: '<img src=x onerror=alert(1)>', file: 'punkte/004.md', revision: 'alt', current: true,
}
const { id: _, angelegt: __, file: ___, revision: ____, current: _____, ...input } = stored

function setUp(answer: () => Promise<{ id: string }> = async () => ({ id: '005' })) {
  const save = vi.fn((_file: string | null, _revision: string | null, _input: PointInput) => answer())
  const app = { save, reload: vi.fn(async () => {}), variant: () => 'a' as string | null, edit: vi.fn(), move: vi.fn(), closed: vi.fn() }
  const box = new TestElement('aside')
  box.hidden = true
  /** Whether nothing in the card can be used; the card itself must keep catching clicks. */
  const locked = () => !box.inert && box.children.length > 0 && box.children.every((part) => (part as TestElement).inert)
  return { app, box, locked, card: new NoteCard(box as unknown as HTMLElement, app) }
}
const place = { geschoss: 'eg', punkt: [1, 2] as [number, number], hoehe: 1.5 }

describe('writing a note', () => {
  it('needs only a text; the rest has defaults', async () => {
    const { app, box, card } = setUp()
    card.write(place, 'In der Luft')
    expect(box.hidden).toBe(false)
    expect(box.textContent).toContain('In der Luft')
    box.all('textarea')[0]!.value = 'Lampe hier\nDimmbar'
    await box.button('Speichern').click()
    expect(app.save.mock.calls).toEqual([[null, null, { titel: 'Lampe hier', text: 'Dimmbar', status: 'offen', mit: ['ich'], prioritaet: 'mittel', regeln: [], varianten: ['a'], ort: place }]])
    expect(app.reload).toHaveBeenCalledOnce()
    expect(box.hidden).toBe(true)
  })
  it('belongs to no variant when there is none', async () => {
    const { app, box, card } = setUp()
    app.variant = () => null
    card.write(place, '')
    box.all('textarea')[0]!.value = 'x'
    await box.button('Speichern').click()
    expect(app.save.mock.calls[0]![2].varianten).toEqual([])
  })
  it('keeps the variant it was written for', async () => {
    const { app, box, card } = setUp()
    card.write(place, '')
    app.variant = () => 'b'
    box.all('textarea')[0]!.value = 'x'
    await box.button('Speichern').click()
    expect(app.save.mock.calls[0]![2].varianten).toEqual(['a'])
  })
  it('sends nothing without a text', async () => {
    const { app, box, card } = setUp()
    card.write(place, '')
    box.all('textarea')[0]!.value = '  \n'
    await box.button('Speichern').click()
    expect(app.save).not.toHaveBeenCalled()
    expect(box.textContent).toContain('Bitte einen Text eintragen.')
  })
  it('keeps the text when saving fails, and while the project changes', async () => {
    const { box, card } = setUp(async () => { throw new Error('Kein Platz') })
    card.write(place, '')
    box.all('textarea')[0]!.value = 'wichtig'
    await box.button('Speichern').click()
    card.refresh([])
    expect(box.hidden).toBe(false)
    expect(box.all('textarea')[0]!.value).toBe('wichtig')
    expect(box.textContent).toContain('Kein Platz')
    expect(box.button('Speichern').disabled).toBe(false)
  })
  it('saves only once however often one clicks', async () => {
    const { app, box, card } = setUp()
    card.write(place, '')
    box.all('textarea')[0]!.value = 'x'
    const button = box.button('Speichern')
    await Promise.all([button.click(), button.click()])
    expect(app.save).toHaveBeenCalledOnce()
  })
  it('cannot be closed or changed while it is being saved', async () => {
    let answer = (_: { id: string }) => {}
    const { app, box, card, locked } = setUp(() => new Promise((resolve) => (answer = resolve)))
    card.write(place, '')
    box.all('textarea')[0]!.value = 'wichtig'
    const saving = box.button('Speichern').click()
    expect([locked(), card.busy]).toEqual([true, true])
    card.close()
    card.refresh([])
    card.remind()
    expect([box.hidden, box.all('textarea')[0]!.value]).toEqual([false, 'wichtig'])
    expect(box.textContent).not.toContain('Bitte zuerst')
    // An error while fetching the project again must still be seen.
    app.reload.mockImplementation(async () => void expect(box.hidden).toBe(false))
    answer({ id: '005' })
    await saving
    expect(app.reload).toHaveBeenCalledOnce()
    expect([box.hidden, locked(), card.busy]).toEqual([true, false, false])
    expect(app.closed).toHaveBeenCalledOnce()
  })
  it('can be used again after saving failed', async () => {
    let fail = (_: Error) => {}
    const { box, card, locked } = setUp(() => new Promise((_, reject) => (fail = reject)))
    card.write(place, '')
    box.all('textarea')[0]!.value = 'wichtig'
    const saving = box.button('Speichern').click()
    card.close()
    fail(new Error('Kein Platz'))
    await saving
    expect([box.hidden, locked(), box.all('textarea')[0]!.value]).toEqual([false, false, 'wichtig'])
    expect(box.textContent).toContain('Kein Platz')
    box.button('Abbrechen').click()
    expect(box.hidden).toBe(true)
  })
  it('asks before it drops a text for another note', () => {
    const { card, box } = setUp()
    expect(card.busy).toBe(false)
    card.write(place, '')
    expect(card.busy).toBe(false)
    box.all('textarea')[0]!.value = 'x'
    expect(card.busy).toBe(true)
    card.remind()
    expect(box.textContent).toContain('Bitte zuerst den offenen Zettel')
    box.button('Abbrechen').click()
    expect([card.busy, box.hidden]).toEqual([false, true])
  })
})

describe('an opened note', () => {
  it('shows its text as text', () => {
    const { box, card } = setUp()
    card.open(stored)
    expect(box.textContent).toContain('Steckdose <b>fehlt</b>')
    expect(box.textContent).toContain('<img src=x onerror=alert(1)>')
    expect([box.all('img'), box.all('b')]).toEqual([[], []])
  })
  it('changes only the status when it is settled', async () => {
    const { app, box, card } = setUp()
    card.open(stored)
    await box.button('Erledigt').click()
    expect(app.save.mock.calls).toEqual([['punkte/004.md', 'alt', { ...input, status: 'geklaert' }]])
    expect(box.hidden).toBe(true)
  })
  it('changes only the place when it is detached or moved', async () => {
    const { app, box, card } = setUp()
    card.open(stored)
    await box.button('Abnehmen').click()
    await card.change(stored, { ort: place })
    expect(app.save.mock.calls.map((c) => c[2])).toEqual([{ ...input, ort: null }, { ...input, ort: place }])
  })
  it('stays open with the message when the file has changed meanwhile', async () => {
    const { box, card } = setUp(async () => { throw new Error('Inzwischen geändert') })
    card.open(stored)
    await box.button('Erledigt').click()
    expect(box.hidden).toBe(false)
    expect(box.textContent).toContain('Inzwischen geändert')
  })
  it('stays as it is while it is being saved, whatever the project says meanwhile', async () => {
    let fail = (_: Error) => {}
    const { box, card } = setUp(() => new Promise((_, reject) => (fail = reject)))
    card.open(stored)
    const saving = box.button('Erledigt').click()
    card.refresh([{ ...stored, titel: 'Neuer Titel' }])
    expect(box.textContent).not.toContain('Neuer Titel')
    fail(new Error('Inzwischen geändert'))
    await saving
    expect(box.textContent).toContain('Inzwischen geändert')
  })
  it('says so when moving it fails, although the card was closed for that', async () => {
    const { box, card } = setUp(async () => { throw new Error('Inzwischen geändert') })
    await card.change(stored, { ort: place })
    expect(box.hidden).toBe(false)
    expect(box.textContent).toContain(stored.titel)
    expect(box.textContent).toContain('Inzwischen geändert')
  })
  it('uses the newest file, and closes when that is gone', async () => {
    const { app, box, card } = setUp()
    card.open(stored)
    card.refresh([{ ...stored, revision: 'neu', titel: 'Neuer Titel' }])
    expect(box.textContent).toContain('Neuer Titel')
    await box.button('Erledigt').click()
    expect(app.save.mock.calls[0]!.slice(0, 2)).toEqual(['punkte/004.md', 'neu'])
    card.open(stored)
    card.refresh([])
    expect(box.hidden).toBe(true)
  })
  it('cannot be changed while its file is faulty', () => {
    const { box, card } = setUp()
    card.open({ ...stored, current: false })
    for (const name of ['Erledigt', 'Bearbeiten', 'Umhängen', 'Abnehmen']) expect(box.button(name).disabled, name).toBe(true)
  })
  it('hands over to the form and to pinning', () => {
    const { app, box, card } = setUp()
    card.open(stored)
    box.button('Bearbeiten').click()
    expect(app.edit).toHaveBeenCalledWith(stored)
    card.open(stored)
    box.button('Umhängen').click()
    expect(app.move).toHaveBeenCalledWith(stored)
    expect(box.hidden).toBe(true)
  })
})
