import { button, byId, el } from './dom.ts'
import { texts } from './texts.ts'

export interface Panel {
  title: string
  body: HTMLElement
  /** Called when the panel is opened, and after every change while it is open. */
  refresh(): unknown
}

/** Buttons in the bar; at most one panel is open at a time. */
export class Panels {
  readonly #panels: { panel: Panel; toggle: HTMLButtonElement }[] = []
  #open: Panel | null = null

  add(panel: Panel) {
    const toggle = button(panel.title, () => this.show(this.#open === panel ? null : panel))
    toggle.setAttribute('aria-expanded', 'false')
    toggle.setAttribute('aria-controls', 'panel')
    this.#panels.push({ panel, toggle })
    byId('panels').append(toggle)
  }

  show(panel: Panel | null) {
    this.#open = panel
    for (const p of this.#panels) p.toggle.setAttribute('aria-expanded', String(p.panel === panel))
    const box = byId('panel')
    box.hidden = panel === null
    box.replaceChildren()
    if (!panel) return
    const close = button('×', () => this.show(null), { title: texts.close, className: 'close' })
    box.append(el('header', {}, el('h2', { textContent: panel.title }), close), panel.body)
    panel.refresh()
  }

  refresh() {
    this.#open?.refresh()
  }
}
