export type Direction = 'forward' | 'back' | 'left' | 'right'

const KEYS: Record<string, Direction> = {
  KeyW: 'forward', ArrowUp: 'forward',
  KeyS: 'back', ArrowDown: 'back',
  KeyA: 'left', ArrowLeft: 'left',
  KeyD: 'right', ArrowRight: 'right',
}
const WALK = 2.2
const RUN = 6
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

/** Keyboard and mouse. The mouse turns the view while captured, or while dragging. */
export class Controls {
  heading = 0
  pitch = 0
  run = false
  readonly pressed = new Set<Direction>()

  constructor(canvas: HTMLCanvasElement) {
    const release = () => {
      this.pressed.clear()
      this.run = false
    }
    addEventListener('keydown', (event) => {
      this.run = event.shiftKey
      const direction = KEYS[event.code]
      if (!direction || event.ctrlKey || event.metaKey || event.altKey) return
      if (event.target instanceof HTMLSelectElement) return
      event.preventDefault()
      this.pressed.add(direction)
    })
    addEventListener('keyup', (event) => {
      this.run = event.shiftKey
      const direction = KEYS[event.code]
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
      // Captured: the view follows the mouse. Dragging: the scene does.
      const sign = captured ? 1 : -1
      this.heading -= event.movementX * DEGREES_PER_PIXEL * sign
      this.pitch = Math.max(-85, Math.min(85, this.pitch - event.movementY * DEGREES_PER_PIXEL * sign))
    })
    canvas.addEventListener('click', async () => {
      if (moved > 4 || document.pointerLockElement === canvas) return
      try {
        await canvas.requestPointerLock()
      } catch {
        // Not allowed here: dragging still works.
      }
    })
  }
}
