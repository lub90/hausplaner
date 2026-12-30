import type { House } from '../kern/schema.ts'
import type { SavedState } from '../server/states.ts'
import { api } from './api.ts'
import { button, el } from './dom.ts'
import type { Panel } from './panels.ts'
import { texts } from './texts.ts'

export interface ViewedState {
  variant: string
  commit: string
  label: string
  house: House
  /** One of the two sides of a comparison. */
  comparing?: 0 | 1
}

/** The house to draw: an old state while one is viewed, else the chosen variant as it is now. */
export const houseOnScreen = (variants: { id: string; house: House | null }[] | undefined, chosen: string | null, viewed: ViewedState | null): House | null =>
  viewed?.house ?? variants?.find((v) => v.id === chosen)?.house ?? null

export const stateLabel = (state: SavedState) => state.names[0] ?? texts.date(state.date)

/** The panel with the saved states of the variant shown. */
export function statesPanel(variant: () => string | null, viewed: () => ViewedState | null, view: (state: ViewedState | null) => void): Panel {
  const message = el('p', { className: 'message' })
  message.setAttribute('role', 'status')
  const name = el('input', { type: 'text', maxLength: 60, placeholder: texts.stateNameHint })
  name.setAttribute('aria-label', texts.stateName)
  const save = button(texts.save, () => act(async (id) => {
    const { created, name: given } = await api.save(id, name.value.trim())
    name.value = ''
    return texts.saved(created, given)
  }))
  name.addEventListener('keydown', (event) => event.key === 'Enter' && save.click())
  const unsaved = el('p', { hidden: true, className: 'hint', textContent: texts.unsaved })
  const list = el('ol', { className: 'states' })
  const body = el('div', {}, el('div', { className: 'row' }, name, save), unsaved, message, list)

  let busy = false
  async function act(task: (variant: string) => Promise<string>) {
    const id = variant()
    if (id === null || busy) return
    busy = true
    body.toggleAttribute('inert', true)
    message.textContent = texts.working
    try {
      message.textContent = await task(id)
      message.classList.remove('error')
    } catch (error) {
      message.textContent = (error as Error).message
      message.classList.add('error')
    } finally {
      busy = false
      body.toggleAttribute('inert', false)
    }
    await refresh()
  }

  const row = (id: string, state: SavedState) =>
    el(
      'li',
      { className: viewed()?.commit === state.commit && viewed()?.variant === id ? 'current' : '' },
      el('strong', { textContent: state.names.join(', ') || texts.unnamed }),
      el('span', { textContent: texts.date(state.date) }),
      el('small', { textContent: state.message }),
      el(
        'div',
        { className: 'row' },
        button(texts.view, () => act(async () => {
          const house = await api.house(id, state.commit)
          // Another variant may have been chosen meanwhile.
          if (variant() === id) view({ variant: id, commit: state.commit, label: stateLabel(state), house })
          return ''
        })),
        button(texts.restore, () => act(async () => {
          const { changed, backup } = await api.restore(id, state.commit)
          view(null)
          return texts.restored(changed, backup !== null)
        })),
      ),
    )

  let asked = 0
  let listed: string | null = null
  async function refresh() {
    const id = variant()
    const turn = ++asked
    // While an old state is shown, saving would mean something else than what is on screen.
    save.disabled = name.disabled = id === null || viewed() !== null
    // Rows of another variant must not stay clickable.
    if (id !== listed) list.replaceChildren()
    listed = id
    if (id === null) return
    try {
      const { states, unsaved: open } = await api.states(id)
      // Only the newest answer counts.
      if (turn !== asked) return
      unsaved.hidden = !open
      list.replaceChildren(...(states.length ? states.map((s) => row(id, s)) : [el('li', { textContent: texts.noStates })]))
    } catch (error) {
      if (turn !== asked) return
      unsaved.hidden = true
      list.replaceChildren(el('li', { className: 'error', textContent: (error as Error).message }))
    }
  }

  return { title: texts.states, body, refresh }
}
