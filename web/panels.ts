import type { IconNode } from 'lucide'
import type { Entry, Menu } from './bar.ts'
import { button, byId, el } from './dom.ts'
import { texts } from './texts.ts'

export interface Panel {
  title: string
  body: HTMLElement
  /** Called when the panel is opened, and after every change while it is open. */
  refresh(): unknown
  /** Called when the panel is closed or another one is opened. */
  close?(): unknown
}

/** Entries in the menus of the bar; at most one panel is open at a time. */
export class Panels {
  readonly #panels: { panel: Panel; entry: Entry }[] = []
  #open: Panel | null = null
  readonly #failed = el('p', { className: 'message error', textContent: texts.panelFailed })

  add(panel: Panel, menu: Menu, icon: IconNode) {
    const entry = menu.entry(panel.title, icon, () => this.show(this.#open === panel ? null : panel))
    entry.button.setAttribute('aria-controls', 'panel')
    entry.expand(false)
    this.#panels.push({ panel, entry })
  }

  show(panel: Panel | null) {
    const last = this.#open
    this.#open = panel
    if (last && last !== panel) last.close?.()
    for (const p of this.#panels) p.entry.expand(p.panel === panel)
    const box = byId('panel')
    box.hidden = panel === null
    box.replaceChildren()
    if (!panel) return
    const close = button('×', () => this.show(null), { title: texts.close, className: 'close' })
    box.append(el('header', {}, el('h2', { textContent: panel.title }), close), this.#failed, panel.body)
    this.refresh()
  }

  /** A panel that fails must stop neither the page nor later updates. */
  refresh() {
    const panel = this.#open
    if (!panel) return
    let failed = false
    try {
      panel.refresh()
    } catch (error) {
      console.error(error)
      failed = true
    }
    this.#failed.hidden = !failed
    panel.body.hidden = failed
  }
}
