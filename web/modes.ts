import type { Location } from '../kern/notes.ts'
import type { StoredPoint } from '../server/load.ts'
import type { NoteCard } from './notecard.ts'
import { pinKey, type PinTool } from './pinning.ts'
import type { Pins, Target } from './pins.ts'
import { texts } from './texts.ts'

interface App {
  measuring: { readonly active: boolean; tap(x: number, y: number): void }
  pinTool: Pick<PinTool, 'active' | 'start' | 'stop' | 'tap'>
  pins: Pick<Pins, 'at'>
  card: Pick<NoteCard, 'busy' | 'remind' | 'close' | 'open' | 'change'> & { write(ort: Location, where: string): void }
  /** Whether notes can be pinned, see `whyNoPin`. */
  possible(): boolean
  describe(target: Target): string
  /** Whether the shift key is held. */
  shift(): boolean
  /** Switches measuring and what the page shows of it. */
  measure(on: boolean): void
  /** Frees the mouse if it is captured. */
  release(): void
  /** Shows the view with its notes, with a free mouse. */
  toView(): void
}

/** Why notes cannot be pinned, or null: an old state may have elements that no longer exist, and after an error the view shows the design before. */
export function whyNoPin(shows: { viewed: unknown; error: string | null; plot: unknown; world: unknown }): string | null {
  if (shows.viewed) return texts.pinOldState
  return shows.error !== null || !shows.plot || !shows.world ? texts.pinNoDesign : null
}

/** What clicks and keys in the view do: measuring, pinning a note, or opening one. Only one of them at a time. */
export class Modes {
  readonly #app: App

  constructor(app: App) {
    this.#app = app
  }

  /** While measuring, the pointer stays free and a click sets a point. */
  measure(on: boolean) {
    if (on) {
      this.#app.release()
      this.#app.pinTool.stop()
    }
    this.#app.measure(on)
  }

  /** Chooses the place of a note, a new one or `point`. */
  pin(point: StoredPoint | null) {
    const { card, measuring, pinTool } = this.#app
    if (!this.#app.possible()) return
    if (card.busy) return card.remind()
    card.close()
    if (measuring.active) this.measure(false)
    this.#app.toView()
    pinTool.start(point)
  }

  togglePin() {
    if (this.#app.pinTool.active) this.#app.pinTool.stop()
    else this.pin(null)
  }

  /** After another design was chosen. */
  check() {
    if (!this.#app.possible()) this.#app.pinTool.stop()
  }

  /** Back to walking. */
  leave() {
    if (this.#app.measuring.active) this.measure(false)
    this.#app.pinTool.stop()
  }

  /** A click at a place in the window; false: nothing here takes it. */
  tap(x: number, y: number): boolean {
    const { card, measuring, pins, pinTool } = this.#app
    if (measuring.active) {
      measuring.tap(x, y)
      return true
    }
    if (pinTool.active) {
      const chosen = pinTool.tap(x, y, this.#app.shift())
      if (chosen?.moving) void card.change(chosen.moving, { ort: chosen.target.ort })
      else if (chosen) card.write(chosen.target.ort, this.#app.describe(chosen.target))
      return true
    }
    const point = pins.at(x, y)
    if (!point) return false
    this.#app.release()
    if (card.busy) card.remind()
    else card.open(point)
    return true
  }

  /** Whether the key was one for pinning. */
  key(event: Parameters<typeof pinKey>[0] & { preventDefault(): void }): boolean {
    const wanted = pinKey(event, this.#app.pinTool.active)
    if (!wanted) return false
    // The letter would end up in the card.
    event.preventDefault()
    if (wanted === 'stop') this.#app.pinTool.stop()
    else this.togglePin()
    return true
  }
}
