import { advise, type Advice, type Kind, type Topic } from '../kern/advice.ts'
import type { Location } from '../kern/notes.ts'
import type { House } from '../kern/schema.ts'
import { texts as common } from '../kern/texts.ts'
import type { World } from '../kern/walk.ts'
import { button, el } from './dom.ts'
import type { Panel } from './panels.ts'
import { texts } from './texts.ts'

const labels = common.advice
/** What stands out comes first. */
const ORDER: Kind[] = ['hinweis', 'fehlt', 'wert']

/** Advice on the house on screen, also for an old state. */
export function advicePanel(app: { house(): House | null; world(): World | null; visit(place: Location): boolean }): Panel {
  const message = el('p', { className: 'message error' })
  message.setAttribute('role', 'status')
  const list = el('div')
  const go = (id: string) => (message.textContent = app.visit({ bauteil: id }) ? '' : texts.placeMissing)
  const entry = ({ kind, place, id, text }: Advice) =>
    el(
      'li',
      { className: `advice-${kind}` },
      el('strong', { textContent: place }),
      el('small', { textContent: labels.kinds[kind] }),
      el('p', { className: 'text', textContent: text }),
      id !== null && el('div', {}, button(texts.goThere, () => go(id))),
    )
  return {
    title: texts.advice,
    body: el('div', {}, el('p', { className: 'message', textContent: labels.about }), message, list),
    refresh() {
      message.textContent = ''
      const house = app.house()
      if (!house) return list.replaceChildren(el('p', { className: 'message', textContent: texts.noAdvice }))
      const all = advise(house, app.world())
      list.replaceChildren(
        ...(Object.keys(labels.topics) as Topic[]).flatMap((topic) => [
          el('h3', { textContent: labels.topics[topic] }),
          el('ul', { className: 'states' }, ...ORDER.flatMap((kind) => all.filter((a) => a.topic === topic && a.kind === kind)).map(entry)),
        ]),
      )
    },
  }
}
