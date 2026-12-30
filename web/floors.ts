import { floorLevels, thickFloors, type FloorLevel } from '../kern/floors.ts'
import type { House } from '../kern/schema.ts'
import { exact, signed } from '../kern/texts.ts'
import { el } from './dom.ts'
import type { Panel } from './panels.ts'
import { texts } from './texts.ts'

const line = (textContent: string, className = 'message') => el('p', { className, textContent })

function layerTable({ layers, thickness }: FloorLevel) {
  const row = (name: string, value: number, className = '') =>
    el('tr', { className }, el('th', { textContent: name, scope: 'row' }), el('td', { textContent: `${exact(value)} m` }))
  return el(
    'table',
    {},
    el('thead', {}, el('tr', {}, el('th', { textContent: texts.layer, scope: 'col' }), el('th', { textContent: texts.layerThickness, scope: 'col' }))),
    el('tbody', {}, ...layers.map((l) => row(l.rohbau ? texts.shellLayer(l.material) : l.material, l.dicke)), row(texts.allLayers, thickness!, 'sum')),
  )
}

function room(level: FloorLevel, seaLevel: number) {
  const height = (value: number | null) => (value === null ? texts.unknownHeight : texts.heights(signed(value), exact(seaLevel + value)))
  return el(
    'section',
    {},
    el('h4', { textContent: level.floor ? `${level.name}: ${level.floor}` : level.name }),
    el(
      'dl',
      {},
      el('dt', { textContent: texts.finishedFloor }), el('dd', { textContent: height(level.finished) }),
      el('dt', { textContent: texts.shellFloor }), el('dd', { textContent: height(level.shell) }),
    ),
    ...(level.reason ? [line(level.reason)] : []),
    ...(level.layers.length ? [layerTable(level)] : []),
  )
}

/** Layers, finished and shell heights of the chosen house, also of an old state. */
export function floorsPanel(chosen: () => House | null): Panel {
  const body = el('div')
  return {
    title: texts.floors,
    body,
    refresh() {
      const house = chosen()
      if (!house) return body.replaceChildren(line(texts.noFloors))
      body.replaceChildren(
        line(texts.heightsNote),
        ...thickFloors(house).map((message) => line(message, 'message error')),
        ...floorLevels(house).flatMap(({ name, rooms }) => [
          el('h3', { textContent: name }),
          ...(rooms.length ? rooms.map((r) => room(r, house.lage.ok_eg_nn)) : [line(texts.noRoomsHere)]),
        ]),
      )
    },
  }
}
