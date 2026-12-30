import { afterEach, describe, expect, it, vi } from 'vitest'
import { Controls, directionOf, stride, turn, type Direction } from './controls.ts'

const go = (keys: Direction[], heading: number, run = false) => stride(new Set(keys), heading, run, 1)

it('walks where the viewer looks', () => {
  expect(go(['forward'], 0)).toEqual([expect.closeTo(1.5), expect.closeTo(0)])
  expect(go(['forward'], 90)).toEqual([expect.closeTo(0), expect.closeTo(1.5)])
  expect(go(['back'], 90)).toEqual([expect.closeTo(0), expect.closeTo(-1.5)])
})
it('steps sideways: looking north, left is west', () => {
  expect(go(['left'], 90)).toEqual([expect.closeTo(-1.5), expect.closeTo(0)])
  expect(go(['right'], 90)).toEqual([expect.closeTo(1.5), expect.closeTo(0)])
})
it('is not faster diagonally, but when running', () => {
  expect(Math.hypot(...go(['forward', 'left'], 30))).toBeCloseTo(1.5)
  expect(Math.hypot(...go(['forward'], 30, true))).toBeCloseTo(4)
})
it('stands still with opposite or no keys', () => {
  expect(go(['forward', 'back'], 30)).toEqual([0, 0])
  expect(go([], 30)).toEqual([0, 0])
})

it('knows W A S D and the arrows', () => {
  expect(['KeyW', 'KeyA', 'KeyS', 'KeyD'].map(directionOf)).toEqual(['forward', 'left', 'back', 'right'])
  expect(['ArrowUp', 'ArrowLeft', 'ArrowDown', 'ArrowRight'].map(directionOf)).toEqual(['forward', 'left', 'back', 'right'])
  expect(directionOf('KeyX')).toBeUndefined()
})
it('turns right and up with the captured mouse, the other way when dragging', () => {
  const view = { heading: 90, pitch: 0 }
  expect(turn(view, 100, -100, true)).toEqual({ heading: expect.closeTo(78), pitch: expect.closeTo(12) })
  expect(turn(view, 100, -100, false)).toEqual({ heading: expect.closeTo(102), pitch: expect.closeTo(-12) })
})
it('never tips over', () => {
  expect(turn({ heading: 0, pitch: 80 }, 0, -1000, true).pitch).toBe(85)
  expect(turn({ heading: 0, pitch: -80 }, 0, 1000, true).pitch).toBe(-85)
})

it('looks where a pose says, and straight ahead without a pitch', () => {
  vi.stubGlobal('addEventListener', () => {})
  const controls = new Controls({ addEventListener() {} } as unknown as HTMLCanvasElement)
  controls.face({ heading: 120, pitch: 35 })
  expect([controls.heading, controls.pitch]).toEqual([120, 35])
  controls.face({ heading: 10 })
  expect([controls.heading, controls.pitch]).toEqual([10, 0])
  vi.unstubAllGlobals()
})

describe('a click into the view', () => {
  function setUp(locked: boolean) {
    const listeners = new Map<string, (event: unknown) => unknown>()
    const canvas = {
      addEventListener: (name: string, listener: (event: unknown) => unknown) => listeners.set(name, listener),
      getBoundingClientRect: () => ({ left: 10, top: 20, width: 800, height: 600 }), focus() {}, setPointerCapture() {}, requestPointerLock: vi.fn(async () => {}),
    }
    vi.stubGlobal('addEventListener', () => {})
    vi.stubGlobal('document', { pointerLockElement: locked ? canvas : null })
    const controls = new Controls(canvas as unknown as HTMLCanvasElement)
    return { controls, canvas, send: (name: string, event = {}) => listeners.get(name)!({ clientX: 100, clientY: 200, buttons: 1, movementX: 0, movementY: 0, ...event }) }
  }
  afterEach(() => vi.unstubAllGlobals())

  it('goes to whoever takes it, else it catches the mouse', async () => {
    const { controls, canvas, send } = setUp(false)
    const tap = vi.fn((_x: number, _y: number) => true)
    controls.tap = tap
    await send('click')
    expect(tap.mock.calls).toEqual([[100, 200]])
    expect(canvas.requestPointerLock).not.toHaveBeenCalled()
    tap.mockReturnValue(false)
    await send('click')
    expect(canvas.requestPointerLock).toHaveBeenCalledOnce()
  })
  it('means the middle of the view while the mouse is caught', async () => {
    const { controls, canvas, send } = setUp(true)
    const tap = vi.fn((_x: number, _y: number) => false)
    controls.tap = tap
    await send('click')
    expect(tap.mock.calls).toEqual([[410, 320]])
    expect(canvas.requestPointerLock).not.toHaveBeenCalled()
  })
  it('is none after dragging', async () => {
    const { controls, send } = setUp(false)
    controls.tap = vi.fn(() => true)
    send('pointerdown', { pointerId: 1 })
    send('pointermove', { movementX: 9 })
    await send('click')
    expect(controls.tap).not.toHaveBeenCalled()
  })
})
