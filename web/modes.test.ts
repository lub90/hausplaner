import { beforeEach, describe, expect, it, vi } from 'vitest'
import { Modes, whyNoPin } from './modes.ts'

const note = { id: '1' } as never
const ort = { geschoss: 'eg', punkt: [1, 2] as [number, number], hoehe: 1.5 }
const target = { part: null, point: {} as never, ort }

/** Tools that remember only whether they are active; `log` holds what was done, in order. */
function setUp() {
  const log: string[] = []
  const does = <A extends unknown[]>(name: string) => vi.fn((..._: A) => void log.push(name))
  const measuring = { active: false, tap: does<[number, number]>('measure point') }
  const pinTool = {
    active: false,
    start: vi.fn((_: unknown) => void (log.push('start pinning'), (pinTool.active = true))),
    stop: vi.fn(() => void (pinTool.active && log.push('stop pinning'), (pinTool.active = false))),
    tap: vi.fn((_x: number, _y: number, _air: boolean): { target: typeof target; moving: never | null } | null => ({ target, moving: null })),
  }
  const card = { busy: false, remind: does('remind'), close: does('close card'), open: does<[unknown]>('open'), write: does<[unknown, string]>('write'), change: vi.fn(async (..._: unknown[]) => void log.push('change')) }
  const found = { note: null as never | null }
  const pins = { at: vi.fn((_x: number, _y: number) => found.note) }
  const shows = { old: false, house: true }
  const app = {
    measuring, pinTool, card, pins,
    possible: () => shows.house && !shows.old,
    describe: () => 'In der Luft',
    shift: vi.fn(() => false),
    measure: vi.fn((on: boolean) => void (log.push(on ? 'measure' : 'stop measuring'), (measuring.active = on))),
    release: does('release mouse'),
    toView: does('show view'),
  }
  return { modes: new Modes(app), app, measuring, pinTool, card, pins, found, shows, log }
}
let t: ReturnType<typeof setUp>
beforeEach(() => void (t = setUp()))

describe('a click', () => {
  it('sets a point while measuring, and opens no icon there', () => {
    t.measuring.active = true
    t.found.note = note
    expect(t.modes.tap(10, 20)).toBe(true)
    expect(t.measuring.tap).toHaveBeenCalledWith(10, 20)
    expect(t.log).toEqual(['measure point'])
  })
  it('pins a new note while pinning, and opens no icon there', () => {
    t.pinTool.active = true
    t.found.note = note
    t.app.shift.mockReturnValue(true)
    expect(t.modes.tap(10, 20)).toBe(true)
    expect(t.pinTool.tap).toHaveBeenCalledWith(10, 20, true)
    expect(t.card.write).toHaveBeenCalledWith(ort, 'In der Luft')
    expect(t.log).toEqual(['write'])
  })
  it('moves the note chosen instead of writing a new one', () => {
    t.pinTool.active = true
    t.pinTool.tap.mockReturnValue({ target, moving: note })
    expect(t.modes.tap(10, 20)).toBe(true)
    expect(t.card.change).toHaveBeenCalledWith(note, { ort })
    expect(t.log).toEqual(['change'])
  })
  it('does nothing while pinning where nothing is, and leaves the mouse free', () => {
    t.pinTool.active = true
    t.pinTool.tap.mockReturnValue(null)
    expect(t.modes.tap(10, 20)).toBe(true)
    expect(t.log).toEqual([])
  })
  it('opens the note under it and frees the mouse', () => {
    t.found.note = note
    expect(t.modes.tap(10, 20)).toBe(true)
    expect(t.pins.at).toHaveBeenCalledWith(10, 20)
    expect(t.card.open).toHaveBeenCalledWith(note)
    expect(t.log).toEqual(['release mouse', 'open'])
  })
  it('never replaces a text that is being written', () => {
    t.found.note = note
    t.card.busy = true
    expect(t.modes.tap(10, 20)).toBe(true)
    expect(t.log).toEqual(['release mouse', 'remind'])
  })
  it('is left to the mouse everywhere else', () => {
    expect(t.modes.tap(10, 20)).toBe(false)
    expect(t.log).toEqual([])
  })
})

describe('pinning', () => {
  it('starts in the view, for a new note or another place', () => {
    t.modes.pin(null)
    expect(t.log).toEqual(['close card', 'show view', 'start pinning'])
    t.modes.pin(note)
    expect(t.pinTool.start.mock.calls).toEqual([[null], [note]])
  })
  it('is not possible in an old state or without a design', () => {
    t.shows.old = true
    t.modes.pin(null)
    Object.assign(t.shows, { old: false, house: false })
    t.modes.pin(null)
    expect(t.log).toEqual([])
  })
  it('ends when an old state or no design is shown, and only then', () => {
    t.modes.pin(null)
    t.modes.check()
    expect(t.pinTool.active).toBe(true)
    t.shows.old = true
    t.modes.check()
    expect(t.pinTool.active).toBe(false)
    t.shows.old = false
    t.modes.pin(null)
    // Such as after an error while drawing another variant.
    t.shows.house = false
    t.modes.check()
    expect(t.pinTool.active).toBe(false)
  })
  it('waits for a text that is being written', () => {
    t.card.busy = true
    t.modes.pin(null)
    expect(t.log).toEqual(['remind'])
  })
})

it('says why nothing can be pinned', () => {
  const fine = { viewed: null, error: null, plot: {}, world: {} }
  expect(whyNoPin(fine)).toBeNull()
  expect(whyNoPin({ ...fine, viewed: {} })).toContain('alten Stand')
  // The view still shows the design before.
  for (const change of [{ error: 'kaputt' }, { plot: null }, { world: null }]) expect(whyNoPin({ ...fine, ...change }), JSON.stringify(change)).toContain('nicht gezeichnet')
})
it('never measures and pins at once', () => {
  t.modes.measure(true)
  expect(t.log).toEqual(['release mouse', 'measure'])
  t.modes.pin(null)
  expect([t.measuring.active, t.pinTool.active]).toEqual([false, true])
  t.modes.measure(true)
  expect([t.measuring.active, t.pinTool.active]).toEqual([true, false])
  t.modes.measure(false)
  expect([t.measuring.active, t.pinTool.active]).toEqual([false, false])
})
it('ends both for the plan', () => {
  t.modes.measure(true)
  t.modes.leave()
  t.modes.pin(null)
  t.modes.leave()
  expect([t.measuring.active, t.pinTool.active]).toEqual([false, false])
})
it('takes its keys, and leaves the others to measuring', () => {
  const key = (name: string) => ({ key: name, ctrlKey: false, metaKey: false, altKey: false, repeat: false, target: null, preventDefault: vi.fn() })
  const press = (name: string) => {
    const event = key(name)
    return [t.modes.key(event), event.preventDefault.mock.calls.length, t.pinTool.active]
  }
  expect(press('Escape')).toEqual([false, 0, false])
  expect(press('m')).toEqual([false, 0, false])
  // The letter must not end up in the card.
  expect(press('z')).toEqual([true, 1, true])
  expect(press('z')).toEqual([true, 1, false])
  press('z')
  expect(press('Escape')).toEqual([true, 1, false])
})
