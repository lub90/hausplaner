import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { PinTool, pinKey } from './pinning.ts'
import { TestElement, testDocument } from './testdom.ts'

beforeEach(() => vi.stubGlobal('document', testDocument))
afterEach(() => vi.unstubAllGlobals())

const target = { part: 'eg-s', point: {} as never, ort: { bauteil: 'eg-s', stelle: [1, 0, 1] as [number, number, number] } }
function setUp(found: typeof target | null = target) {
  const pins = { target: vi.fn((_x: number, _y: number, _air: number | null) => found), preview: vi.fn() }
  const box = new TestElement('section')
  const changed = vi.fn()
  const tool = new PinTool(box as unknown as HTMLElement, pins, (t) => `Wand ${t.part}`, changed)
  return { tool, pins, box, changed }
}
const at = [10, 20] as const

it('shows the element under the pointer until it is stopped', () => {
  const { tool, pins, box, changed } = setUp()
  tool.pointer = [...at]
  tool.frame('blick 1', false)
  expect(pins.target).not.toHaveBeenCalled()
  tool.start(null)
  expect([tool.active, box.hidden, changed.mock.calls.length]).toEqual([true, false, 1])
  tool.frame('blick 1', false)
  expect(pins.target).toHaveBeenLastCalledWith(10, 20, null)
  expect(pins.preview).toHaveBeenLastCalledWith(target)
  expect(box.textContent).toContain('Wand eg-s')
  tool.stop()
  expect(pins.preview).toHaveBeenLastCalledWith(null)
  expect([tool.active, box.hidden, changed.mock.calls.length]).toEqual([false, true, 2])
})
it('looks again only when something has moved', () => {
  const { tool, pins } = setUp()
  tool.start(null)
  tool.pointer = [...at]
  for (const view of ['a', 'a', 'b']) tool.frame(view, false)
  expect(pins.target).toHaveBeenCalledTimes(2)
  tool.pointer = [11, 20]
  tool.frame('b', false)
  tool.frame('b', true)
  expect(pins.target).toHaveBeenCalledTimes(4)
})
it('hangs notes in the air with the button or the shift key, as far away as the wheel says', () => {
  // Nothing found: choosing goes on.
  const { tool, pins, box } = setUp(null)
  tool.start(null)
  const air = () => pins.target.mock.lastCall![2]
  tool.tap(...at, false)
  expect(air()).toBeNull()
  tool.tap(...at, true)
  expect(air()).toBe(1.5)
  box.button('In die Luft').click()
  tool.wheel(-100)
  tool.tap(...at, false)
  expect(air()).toBeCloseTo(1.6)
  for (let i = 0; i < 100; i++) tool.wheel(-100)
  tool.tap(...at, false)
  expect(air()).toBe(5)
  for (let i = 0; i < 100; i++) tool.wheel(100)
  tool.tap(...at, false)
  expect(air()).toBe(0.5)
})
it('shows the place at once when it starts again', () => {
  const { tool, pins } = setUp()
  tool.pointer = [...at]
  for (let i = 0; i < 2; i++) {
    tool.start(null)
    tool.frame('a', false)
    expect(pins.preview).toHaveBeenLastCalledWith(target)
    tool.stop()
  }
})
it('starts on surfaces again after a note in the air', () => {
  const { tool, pins, box } = setUp()
  const pressed = () => box.button('In die Luft').attributes.get('aria-pressed')
  tool.start(null)
  expect(pressed()).toBe('false')
  box.button('In die Luft').click()
  expect(pressed()).toBe('true')
  tool.stop()
  tool.start(null)
  tool.tap(...at, false)
  expect(pins.target).toHaveBeenLastCalledWith(10, 20, null)
  expect(pressed()).toBe('false')
})
it('ends with the click that pins, and says which note was moved', () => {
  const { tool, pins } = setUp()
  const note = { id: '1' } as never
  tool.start(note)
  expect(tool.tap(...at, false)).toEqual({ target, moving: note })
  expect(pins.target).toHaveBeenLastCalledWith(10, 20, null)
  expect(tool.active).toBe(false)
})
it('goes on when there is nothing under the pointer', () => {
  const { tool, box, pins } = setUp(null)
  tool.start(null)
  expect(tool.tap(...at, false)).toBeNull()
  expect(tool.active).toBe(true)
  tool.pointer = [...at]
  tool.frame('a', false)
  expect(pins.preview).toHaveBeenLastCalledWith(null)
  expect(box.textContent).toContain('Hier ist nichts')
})
it('stops with its button', () => {
  const { tool, box } = setUp()
  tool.start(null)
  box.button('Abbrechen').click()
  expect(tool.active).toBe(false)
})
it('listens to its keys, but not in fields', () => {
  const key = (name: string, more = {}) => ({ key: name, ctrlKey: false, metaKey: false, altKey: false, repeat: false, target: null, ...more })
  expect([pinKey(key('z'), false), pinKey(key('Z'), true), pinKey(key('Escape'), true), pinKey(key('Escape'), false), pinKey(key('a'), true)]).toEqual(['toggle', 'toggle', 'stop', null, null])
  for (const held of ['altKey', 'metaKey']) expect(pinKey(key('z', { [held]: true }), false), held).toBeNull()
  expect([pinKey(key('z', { ctrlKey: true }), false), pinKey(key('z', { repeat: true }), false), pinKey(key('z', { target: { closest: () => ({}) } }), false)]).toEqual([null, null, null])
})
