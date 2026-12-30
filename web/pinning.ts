import type { StoredPoint } from '../server/load.ts'
import { button, el } from './dom.ts'
import type { Target } from './pins.ts'
import { texts } from './texts.ts'

/** Distance of a note in the air in metres: at first, limits, and change by one step of the wheel. */
const [AWAY, NEAREST, FARTHEST, STEP] = [1.5, 0.5, 5, 0.1]

type Key = Pick<KeyboardEvent, 'key' | 'ctrlKey' | 'metaKey' | 'altKey' | 'repeat'> & { target: unknown }

/** What a key does. Typing in a field never pins. */
export function pinKey(event: Key, active: boolean): 'toggle' | 'stop' | null {
  if (event.ctrlKey || event.metaKey || event.altKey || event.repeat) return null
  if ((event.target as Partial<Element> | null)?.closest?.('input, select, textarea')) return null
  if (event.key.toLowerCase() === 'z') return 'toggle'
  return active && event.key === 'Escape' ? 'stop' : null
}

interface Places {
  target(x: number, y: number, air: number | null): Target | null
  preview(target: Target | null): void
}

/** Choosing the place of a note with the pointer. */
export class PinTool {
  active = false
  /** Place of the pointer in the window. */
  pointer: [number, number] | null = null
  readonly #box: HTMLElement
  readonly #places: Places
  readonly #changed: () => void
  readonly #describe: (target: Target) => string
  readonly #where = el('span')
  readonly #inAir = button(texts.pinInAir, () => this.#setAir(!this.#air), { title: texts.pinInAirHint })
  #moving: StoredPoint | null = null
  #air = false
  #away = AWAY
  #last = ''

  constructor(box: HTMLElement, places: Places, describe: (target: Target) => string, changed: () => void) {
    this.#box = box
    this.#places = places
    this.#describe = describe
    this.#changed = changed
    box.replaceChildren(this.#where, this.#inAir, button(texts.cancel, () => this.stop()))
    this.#setAir(false)
  }

  /** `moving`: the note that gets another place; null for a new one. */
  start(moving: StoredPoint | null) {
    this.#moving = moving
    this.active = true
    this.#last = ''
    this.#where.textContent = texts.pinNowhere
    this.#setAir(false)
    this.#box.hidden = false
    this.#changed()
  }

  stop() {
    if (!this.active) return
    this.active = false
    this.#moving = null
    this.#box.hidden = true
    this.#places.preview(null)
    this.#changed()
  }

  wheel(delta: number) {
    this.#away = Math.min(FARTHEST, Math.max(NEAREST, this.#away - Math.sign(delta) * STEP))
  }

  /** Before each picture. `view` changes with whatever is on screen; Shift hangs the note in the air. */
  frame(view: string, shift: boolean) {
    if (!this.active) return
    const air = this.#distance(shift)
    const now = [view, this.pointer, air].join(' ')
    if (now === this.#last) return
    this.#last = now
    const target = this.pointer && this.#places.target(...this.pointer, air)
    this.#places.preview(target)
    this.#where.textContent = target ? this.#describe(target) : texts.pinNowhere
  }

  /** A click: the place chosen, which ends choosing. */
  tap(x: number, y: number, shift: boolean): { target: Target; moving: StoredPoint | null } | null {
    const target = this.active && this.#places.target(x, y, this.#distance(shift))
    if (!target) return null
    const moving = this.#moving
    this.stop()
    return { target, moving }
  }

  #distance(shift: boolean) {
    return this.#air || shift ? this.#away : null
  }
  #setAir(on: boolean) {
    this.#air = on
    this.#inAir.setAttribute('aria-pressed', String(on))
  }
}
