import type { World } from '../kern/walk.ts'
import { parseViewpoint, poseFor, type View } from '../kern/viewpoint.ts'
import type { Progress } from './daylight.ts'
import { texts } from './texts.ts'

/** What following an address needs from the page. */
export interface Viewer {
  hash(): string
  variants(): string[]
  /** The variant on screen; null while an old state is shown. */
  shown(): string | null
  /** Shows the current state of a variant. */
  choose(variant: string): void
  world(): World | null
  stand(view: View): void
  /** Marks on the page that `npm run bild` waits for. */
  marks: DOMStringMap
  changed(): void
}

/** The viewpoint in the page's address (docs/architekt-mit-claude.md). */
export class Address {
  /** What is wrong with the viewpoint in the address. */
  error: string | null = null
  readonly #viewer: Viewer
  #arrived = false

  constructor(viewer: Viewer) {
    this.#viewer = viewer
  }

  /** After loading. Only once: later changes of the project leave the viewer where they are. */
  arrive() {
    if (this.#arrived || !this.#viewer.world()) return
    this.#arrived = true
    this.follow()
  }

  follow() {
    const address = this.#viewer.hash()
    this.error = address.length > 1 ? this.#goTo(address.slice(1)) : null
    Object.assign(this.#viewer.marks, { ansicht: address, fehler: this.error ?? '' })
    this.#viewer.changed()
  }

  #goTo(text: string): string | null {
    const read = parseViewpoint(text)
    if (!read.ok) return read.errors.join(' ')
    const { variant } = read.value
    if (variant !== null && variant !== this.#viewer.shown()) {
      if (!this.#viewer.variants().includes(variant)) return texts.variantUnknown(variant)
      this.#viewer.choose(variant)
    }
    const world = this.#viewer.world()
    const view = world && poseFor(world, read.value)
    if (!view) return texts.placeMissing
    this.#viewer.stand(view)
    return null
  }
}

/** The calculated light as a mark: its share, 1 when done, -1 when it failed. */
export const lightMark = ({ kind, share }: Progress) => String(kind === 'failed' ? -1 : kind === 'done' ? 1 : share)
