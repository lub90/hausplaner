import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { testHouse, testPlot } from '../kern/testhouse.ts'
import { parseHouse, parsePlot } from '../kern/validate.ts'
import { createWorld } from '../kern/walk.ts'
import type { Progress } from './daylight.ts'
import { firstChoice, hasFailed, isChoice, lightNotes, lightPanel, positionFor, progressText } from './light.ts'
import { TestElement, testDocument } from './testdom.ts'
import { texts } from './texts.ts'

const place = { breite: 48, laenge: 9, zeitzone: 'Europe/Berlin' }
const noon = { date: '2026-06-21', time: '13:30', sky: 'sonnig', lamps: true } as const
const world = (height: number | null) => {
  const plot = testPlot()
  plot.nachbargebaeude![0]!.hoehe_m = height
  const [p, h] = [parsePlot(JSON.stringify(plot)), parseHouse(JSON.stringify(testHouse()))]
  if (!p.ok || !h.ok) throw new Error('test data')
  return createWorld(p.value, h.value)
}

/** With a room, for which a lamp is assumed. */
const lit = () => {
  const house = testHouse()
  house.geschosse[0]!.raeume = [{ id: 'bad', name: 'Bad', umriss: [[0.3, 0.3], [4, 0.3], [4, 4], [0.3, 4]] }]
  const [p, h] = [parsePlot(JSON.stringify({ ...testPlot(), nachbargebaeude: [] })), parseHouse(JSON.stringify(house))]
  if (!p.ok || !h.ok) throw new Error('test data')
  return createWorld(p.value, h.value)
}

it('starts with noon today', () => {
  expect(firstChoice(new Date(2026, 0, 5, 23, 59))).toEqual({ date: '2026-01-05', time: '12:00', sky: 'sonnig', lamps: true })
})

it('takes only a whole date with a usual year', () => {
  expect(isChoice(noon)).toBe(true)
  for (const date of ['20266-01-01', '0002-01-01', '', '2026-1-1']) expect(isChoice({ date, time: '12:00' })).toBe(false)
  expect(isChoice({ date: '2026-01-01', time: '' })).toBe(false)
})

it('says in words where the sun stands, and does not promise a sun that is not there', () => {
  const names = [0, 44, 90, 135, 180, 225, 270, 315, 350].map((azimuth) => /im (\S+),/.exec(texts.sunAt(30, azimuth))![1])
  expect(names).toEqual(['Norden', 'Nordosten', 'Osten', 'Südosten', 'Süden', 'Südwesten', 'Westen', 'Nordwesten', 'Norden'])
  expect(texts.progress('preview', 0, true)).toContain('Sonne')
  expect(texts.progress('preview', 0, false)).not.toContain('Sonne')
})

it('names lamps that could not be calculated instead of doubting all light', () => {
  const lamps: Progress = { kind: 'failed', share: 0, lamps: true }
  expect(progressText(lamps)).toBe(texts.lampsFailed)
  expect(progressText({ kind: 'failed', share: 0 })).toBe(texts.progress('failed', 0))
  expect(hasFailed(lamps)).toBe(true)
})

it('names missing corner shadows, and only then', () => {
  expect(progressText({ kind: 'done', share: 1 })).toBe(texts.progress('done', 1))
  expect(progressText({ kind: 'done', share: 1, corners: 'failed' })).toBe(`${texts.progress('done', 1)} ${texts.cornersFailed}`)
  const all: Progress[] = [{ kind: 'done', share: 1 }, { kind: 'done', share: 1, corners: 'failed' }, { kind: 'failed', share: 0 }]
  expect(all.map(hasFailed)).toEqual([false, true, true])
})

describe('notes', () => {
  it('say nothing while everything is known', () => {
    expect(lightNotes(place, noon, world(6))).toEqual([])
    expect(lightNotes(place, noon, null)).toEqual([])
  })
  it('name what is missing', () => {
    expect(positionFor(null, noon)).toBeNull()
    // Nothing is loaded yet, so nothing is missing either.
    expect(lightNotes(null, noon, null)).toEqual([])
    expect(lightNotes(null, noon, world(6))).toEqual([expect.stringContaining('standort')])
    expect(lightNotes(place, noon, world(null))).toEqual([expect.stringContaining('ohne Schatten: Nachbar')])
  })
  it('name rooms for which a lamp is assumed', () => {
    expect(lightNotes(place, noon, lit())).toContainEqual(expect.stringMatching(/Ohne Lampe im Projekt: Bad\. .*150 Lumen/))
  })
  it('leave a low sun in peace', () => {
    const early = { ...noon, time: '06:00' }
    expect(positionFor(place, early)!.altitude).toBeLessThan(10)
    expect(lightNotes(place, early, world(6))).toEqual([])
  })
  it('tell at night where light comes from, and how to get some', () => {
    const night = { ...noon, time: '01:00' }
    expect(lightNotes(place, night, lit())).toEqual([texts.night, expect.stringContaining('Ohne Lampe im Projekt: Bad.')])
    expect(lightNotes(place, { ...night, lamps: false }, lit())).toEqual([texts.nightDark, expect.any(String)])
    // Without rooms and lamps there is nothing to switch on.
    expect(lightNotes(place, night, world(6))).toEqual([texts.nightNoLamps])
    expect(lightNotes(place, { ...night, lamps: false }, world(6))).toEqual([texts.nightNoLamps])
  })
})

describe('panel', () => {
  beforeEach(() => {
    vi.stubGlobal('document', testDocument)
    vi.stubGlobal('Option', class extends TestElement { constructor(text: string, value: string) { super('option'); Object.assign(this, { textContent: text, value }) } })
  })
  afterEach(() => vi.unstubAllGlobals())
  const open = (at: typeof place | null) => {
    const choice = firstChoice()
    const calls: string[] = []
    const panel = lightPanel({ place: () => at, world: () => lit() }, choice, () => calls.push('light'), () => calls.push('lamps'))
    panel.refresh()
    const inputs = (panel.body as unknown as TestElement).all('input')
    return { choice, calls, inputs, panel, lamps: inputs.find((i) => (i as unknown as { type: string }).type === 'checkbox')! }
  }
  const change = (input: TestElement) => input.listeners.get('change')!({})
  it('switches the lamps for themselves, on at first', () => {
    const { choice, calls, lamps, inputs, panel } = open(place)
    expect([lamps.checked, choice.lamps]).toEqual([true, true])
    lamps.checked = false
    change(lamps)
    expect([choice.lamps, calls]).toEqual([false, ['lamps']])
    const time = inputs.find((i) => (i as unknown as { type: string }).type === 'time')!
    time.value = '01:00'
    change(time)
    expect(calls).toEqual(['lamps', 'light'])
    expect((panel.body as unknown as TestElement).textContent).toContain(texts.nightDark)
    lamps.checked = true
    change(lamps)
    // The note follows the switch.
    expect((panel.body as unknown as TestElement).textContent).toContain(texts.night)
  })
  it('lets lamps be switched without a location, where date, time and sky mean nothing', () => {
    const { lamps, inputs, panel } = open(null)
    expect([lamps.disabled, ...inputs.filter((i) => i !== lamps).map((i) => i.disabled)]).toEqual([false, true, true])
    expect((panel.body as unknown as TestElement).all('select')[0]!.disabled).toBe(true)
  })
})
