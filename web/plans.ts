import { api } from './api.ts'
import { button, el } from './dom.ts'
import type { Panel } from './panels.ts'
import type { ViewedState } from './states.ts'
import { texts } from './texts.ts'

/** Downloads the floor plans of the variant and state on screen. */
export function plansPanel(variant: () => string | null, viewed: () => ViewedState | null): Panel {
  const what = el('p', { className: 'message' })
  const message = el('p', { className: 'message' })
  message.setAttribute('role', 'status')
  const scale = el('select', {}, new Option('1:100', '100'), new Option('1:50', '50'))
  const load = button(texts.plansLoad, async () => {
    const id = variant()
    if (id === null || load.disabled) return
    load.disabled = true
    message.classList.remove('error')
    message.textContent = texts.working
    try {
      const { value } = scale
      const url = URL.createObjectURL(await api.plan(id, value, viewed()?.commit ?? null))
      const file = texts.plansFile(id, value)
      el('a', { href: url, download: file }).click()
      // The browser has taken the file over by then.
      setTimeout(() => URL.revokeObjectURL(url), 60_000)
      message.textContent = texts.plansDone(file)
    } catch (error) {
      message.textContent = (error as Error).message
      message.classList.add('error')
    } finally {
      load.disabled = variant() === null
    }
  })
  const body = el(
    'div', {}, what,
    el('div', { className: 'row' }, el('label', {}, `${texts.plansScale} `, scale), load),
    message, el('p', { className: 'message', textContent: texts.plansNote }),
  )
  return {
    title: texts.plans,
    body,
    refresh() {
      const id = variant()
      load.disabled = id === null
      what.textContent = id === null ? '' : texts.plansWhat(id, viewed()?.label ?? null)
    },
  }
}
