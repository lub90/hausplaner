import type { IconNode } from 'lucide'
import { button, el } from './dom.ts'

const SVG = 'http://www.w3.org/2000/svg'

function picture(icon: IconNode): SVGElement {
  const svg = document.createElementNS(SVG, 'svg') as SVGElement
  svg.setAttribute('viewBox', '0 0 24 24')
  // The text next to it says the same.
  svg.setAttribute('aria-hidden', 'true')
  svg.append(
    ...icon.map(([tag, attributes]) => {
      const shape = document.createElementNS(SVG, tag)
      for (const [name, value] of Object.entries(attributes)) shape.setAttribute(name, String(value))
      return shape
    }),
  )
  return svg
}

let menus = 0

/**
 * A group in the bar that opens a list of entries. The browser closes the list on Escape,
 * on a click elsewhere and when another one opens.
 */
export class Menu {
  readonly #group: HTMLButtonElement
  readonly #list: HTMLElement
  readonly #entries: Entry[] = []

  constructor(bar: HTMLElement, title: string, icon: IconNode) {
    this.#list = el('div', { id: `menu-${++menus}`, className: 'menu' })
    this.#list.setAttribute('popover', 'auto')
    this.#group = el('button', { type: 'button' }, picture(icon), title)
    this.#group.setAttribute('popovertarget', this.#list.id)
    for (const part of [this.#group, this.#list]) part.addEventListener('keydown', (event) => this.#move(event))
    bar.append(this.#group, this.#list)
  }

  entry(text: string, icon: IconNode, onclick: () => unknown): Entry {
    const entry = new Entry(
      () => {
        this.#list.hidePopover()
        onclick()
      },
      () => this.#group.classList[this.#entries.some((e) => e.marks) ? 'add' : 'remove']('marked'),
    )
    entry.show(text, icon)
    this.#entries.push(entry)
    this.#list.append(entry.button)
    return entry
  }

  /** A control that is no button, such as a list of choices. */
  field(text: string, icon: IconNode, control: HTMLElement) {
    this.#list.append(el('label', {}, picture(icon), text, control))
  }

  close() {
    this.#list.hidePopover()
  }

  /** Arrow keys walk through the house unless the list is open. */
  #move(event: KeyboardEvent) {
    if (!this.#list.matches(':popover-open')) return
    // The browser closes the list; a measurement that has begun stays.
    if (event.key === 'Escape') event.stopPropagation()
    const step = { ArrowDown: 1, ArrowUp: -1 }[event.key]
    if (!step) return
    const target = event.target as HTMLElement
    const buttons = this.#entries.map((e) => e.button).filter((b) => !b.hidden)
    const at = buttons.indexOf(target as HTMLButtonElement)
    // A list of choices in the menu has its own use for these keys.
    if (at < 0 && target !== this.#group) return
    event.preventDefault()
    event.stopPropagation()
    const next = at < 0 ? (step > 0 ? 0 : buttons.length - 1) : (at + step + buttons.length) % buttons.length
    buttons[next]?.focus()
  }
}

export class Entry {
  readonly button: HTMLButtonElement
  readonly #changed: () => void
  /** Whether it marks its group. */
  marks = false

  constructor(onclick: () => unknown, changed: () => void) {
    this.button = button('', onclick)
    this.#changed = changed
  }

  show(text: string, icon: IconNode) {
    this.button.replaceChildren(picture(icon), text)
  }

  set hidden(hidden: boolean) {
    this.button.hidden = hidden
  }

  /** For an entry that is switched on and off; a tool in use also marks the group. */
  press(on: boolean, tool = false) {
    this.marks = on && tool
    this.button.setAttribute('aria-pressed', String(on))
    this.#changed()
  }

  /** For an entry with a panel; an open one also marks the group. */
  expand(on: boolean) {
    this.marks = on
    this.button.setAttribute('aria-expanded', String(on))
    this.#changed()
  }
}
