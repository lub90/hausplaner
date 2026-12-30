export type Direction = 'forward' | 'back' | 'left' | 'right'

const KEYS: Record<string, Direction> = {
  KeyW: 'forward', ArrowUp: 'forward',
  KeyS: 'back', ArrowDown: 'back',
  KeyA: 'left', ArrowLeft: 'left',
  KeyD: 'right', ArrowRight: 'right',
}
const WALK = 1.5
const RUN = 4
const DEGREES_PER_PIXEL = 0.12

const radians = (degrees: number) => (degrees * Math.PI) / 180

/** Way walked in metres as [east, north]. Heading in degrees, counterclockwise from east. */
export function stride(pressed: ReadonlySet<Direction>, heading: number, run: boolean, seconds: number): [number, number] {
  const forward = Number(pressed.has('forward')) - Number(pressed.has('back'))
  const left = Number(pressed.has('left')) - Number(pressed.has('right'))
  const length = Math.hypot(forward, left)
  if (length === 0) return [0, 0]
  const way = ((run ? RUN : WALK) * seconds) / length
  const c = Math.cos(radians(heading))
  const s = Math.sin(radians(heading))
  return [(forward * c - left * s) * way, (forward * s + left * c) * way]
}

export const directionOf = (code: string): Direction | undefined => KEYS[code]

/** Captured: the view follows the mouse. Dragging: the scene does. */
export function turn(view: { heading: number; pitch: number }, dx: number, dy: number, captured: boolean) {
  const sign = captured ? 1 : -1
  return {
    heading: view.heading - dx * DEGREES_PER_PIXEL * sign,
    pitch: Math.max(-85, Math.min(85, view.pitch - dy * DEGREES_PER_PIXEL * sign)),
  }
}

/** Keyboard and mouse. The mouse turns the view while captured, or while dragging. */
export class Controls {
  heading = 0
  pitch = 0
  run = false
  readonly pressed = new Set<Direction>()
  /** Takes a click at a place in the window; true: it does not catch the mouse. While that is caught, the place is the middle. */
  tap: ((x: number, y: number) => boolean) | null = null

  /** Looks straight ahead unless the pose says otherwise. */
  face({ heading, pitch = 0 }: { heading: number; pitch?: number }) {
    Object.assign(this, { heading, pitch })
  }

  constructor(canvas: HTMLCanvasElement) {
    const release = () => {
      this.pressed.clear()
      this.run = false
    }
    addEventListener('keydown', (event) => {
      this.run = event.shiftKey
      const direction = directionOf(event.code)
      if (!direction || event.ctrlKey || event.metaKey || event.altKey) return
      if (event.target instanceof Element && event.target.closest('input, select, textarea')) return
      event.preventDefault()
      this.pressed.add(direction)
    })
    addEventListener('keyup', (event) => {
      this.run = event.shiftKey
      const direction = directionOf(event.code)
      if (direction) this.pressed.delete(direction)
    })
    addEventListener('blur', release)

    let moved = 0
    canvas.addEventListener('pointerdown', (event) => {
      moved = 0
      canvas.focus()
      canvas.setPointerCapture(event.pointerId)
    })
    canvas.addEventListener('pointermove', (event) => {
      const captured = document.pointerLockElement === canvas
      if (!captured && !(event.buttons & 1)) return
      moved += Math.abs(event.movementX) + Math.abs(event.movementY)
      Object.assign(this, turn(this, event.movementX, event.movementY, captured))
    })
    canvas.addEventListener('click', async (event) => {
      if (moved > 4) return
      const captured = document.pointerLockElement === canvas
      const middle = () => {
        const { left, top, width, height } = canvas.getBoundingClientRect()
        return [left + width / 2, top + height / 2] as const
      }
      if (this.tap?.(...(captured ? middle() : ([event.clientX, event.clientY] as const))) || captured) return
      try {
        await canvas.requestPointerLock()
      } catch {
        // Not allowed here: dragging still works.
      }
    })
  }
}
