import { areaText, livingAreas, type HouseAreas } from '../kern/living.ts'
import type { House } from '../kern/schema.ts'
import type { AppState } from '../server/load.ts'
import { el } from './dom.ts'
import type { Panel } from './panels.ts'
import { texts } from './texts.ts'

const cell = (value: number | null) => el('td', { textContent: areaText(value) })

function table(areas: HouseAreas) {
  const row = (name: string, floor: number | null, living: number | null, className = '') =>
    el('tr', { className }, el('th', { textContent: name, scope: 'row' }), cell(floor), cell(living))
  return el(
    'table',
    {},
    el('thead', {}, el('tr', {}, el('th', {}), el('th', { textContent: texts.floorArea, scope: 'col' }), el('th', { textContent: texts.livingArea, scope: 'col' }))),
    el(
      'tbody',
      {},
      ...areas.storeys.flatMap((s) => [
        row(s.name, s.floor, s.living, 'sum'),
        ...s.rooms.map((r) => row(texts.roomShare(r.name, r.share), r.floor, r.living)),
      ]),
      ...(areas.terraces.length ? [el('tr', { className: 'sum' }, el('th', { textContent: texts.outsideAreas, scope: 'row' }), el('td'), el('td'))] : []),
      ...areas.terraces.map((t) => row(t.name, t.area, t.living)),
      row(texts.wholeHouse, areas.floor, areas.living, 'sum'),
    ),
  )
}

/** Areas of the chosen house, also of an old state. They need no plot. */
export function areasPanel(app: { state(): AppState | null; house(): House | null }): Panel {
  const body = el('div')
  return {
    title: texts.areas,
    body,
    refresh() {
      const [state, house] = [app.state(), app.house()]
      if (!state) return
      if (!house) return body.replaceChildren(el('p', { className: 'message', textContent: texts.noAreas }))
      const areas = livingAreas(house, state.terraceShare)
      body.replaceChildren(
        el('p', { className: 'message', textContent: texts.footprint(areaText(areas.footprint)) }),
        ...areas.reasons.map((reason) => el('p', { className: 'message error', textContent: reason })),
        ...areas.storeys.flatMap((s) => s.notes).map((note) => el('p', { className: 'message', textContent: note })),
        table(areas),
        el('p', { className: 'message', textContent: texts.areaRules(state.terraceShare) }),
      )
    },
  }
}
