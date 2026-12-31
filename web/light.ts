import type { Place } from '../kern/schema.ts'
import { SKIES, type SkyKind } from '../kern/sky.ts'
import { sunPosition, type SunPosition } from '../kern/sun.ts'
import { lampNotes } from '../kern/lamps.ts'
import type { World } from '../kern/walk.ts'
import type { Progress } from './daylight.ts'
import { el } from './dom.ts'
import type { Panel } from './panels.ts'
import { texts } from './texts.ts'

const two = (n: number) => String(n).padStart(2, '0')
const today = (now = new Date()) => `${now.getFullYear()}-${two(now.getMonth() + 1)}-${two(now.getDate())}`

export interface LightChoice {
  date: string
  time: string
  sky: SkyKind
  /** Whether all lamps are on. */
  lamps: boolean
}
export const firstChoice = (now = new Date()): LightChoice => ({ date: today(now), time: '12:00', sky: 'sonnig', lamps: true })

/** Date inputs accept years with more than four digits, and hand over half-typed ones as empty or as year 2. */
export const isChoice = ({ date, time }: Pick<LightChoice, 'date' | 'time'>) =>
  /^(1[89]|2\d)\d\d-\d\d-\d\d$/.test(date) && /^\d\d:\d\d$/.test(time)

export const positionFor = (place: Place | null, { date, time }: LightChoice): SunPosition | null => (place ? sunPosition(place, date, time) : null)

export const progressText = (p: Progress) => [p.lamps ? texts.lampsFailed : texts.progress(p.kind, p.share, p.sun), ...(p.corners ? [texts.cornersFailed] : [])].join(' ')

export const hasFailed = (p: Progress) => p.kind === 'failed' || p.corners === 'failed'

/** What limits the light shown, in words. */
export function lightNotes(place: Place | null, choice: LightChoice, world: World | null): string[] {
  const position = positionFor(place, choice)
  // Every room has a lamp, if need be an assumed one.
  const some = world?.house?.geschosse.some((s) => s.raeume.length || s.lampen.length)
  const unknown = world?.neighbours.filter((n) => n.certainty === 'unknown').map((n) => n.name) ?? []
  return [
    ...(place || !world ? [] : [texts.placeUnknown]),
    ...(position && position.altitude <= 0 ? [!some ? texts.nightNoLamps : choice.lamps ? texts.night : texts.nightDark] : []),
    ...(unknown.length ? [texts.noShadowFrom(unknown)] : []),
    ...(world?.house ? lampNotes(world.house) : []),
  ]
}

export function lightPanel(source: { place(): Place | null; world(): World | null }, choice: LightChoice, onChange: () => void, onLamps: () => void): Panel & { progress(p: Progress): void } {
  const date = el('input', { type: 'date', value: choice.date, min: '1800-01-01', max: '2999-12-31', required: true })
  const time = el('input', { type: 'time', value: choice.time, required: true })
  const sky = el('select', {}, ...SKIES.map((kind) => new Option(texts.skies[kind], kind)))
  sky.value = choice.sky
  const lamps = el('input', { type: 'checkbox', checked: choice.lamps })
  lamps.addEventListener('change', () => {
    choice.lamps = lamps.checked
    refresh()
    onLamps()
  })
  const change = () => {
    const next = { date: date.value, time: time.value.slice(0, 5), sky: sky.value }
    // The last possible choice stays.
    if (!isChoice(next)) return
    if (next.date === choice.date && next.time === choice.time && next.sky === choice.sky) return
    Object.assign(choice, next)
    refresh()
    onChange()
  }
  for (const input of [date, time, sky]) input.addEventListener('change', change)
  const sun = el('p', { className: 'message' })
  const status = el('p', { className: 'message' })
  status.setAttribute('role', 'status')
  const notes = el('div')
  const field = (name: string, input: HTMLElement) => el('label', { className: 'field' }, el('span', { textContent: name }), input)

  const refresh = () => {
    const place = source.place()
    const position = positionFor(place, choice)
    for (const input of [date, time, sky]) input.disabled = place === null
    sun.textContent = position && position.altitude > 0 ? texts.sunAt(position.altitude, position.azimuth) : ''
    notes.replaceChildren(...lightNotes(place, choice, source.world()).map((text) => el('p', { className: 'hint', textContent: text })))
  }
  return {
    title: texts.light,
    body: el('div', {}, field(texts.dateLabel, date), field(texts.clock, time), field(texts.skyKind, sky), el('label', { className: 'switch' }, lamps, el('span', { textContent: texts.lamps })), sun, status, notes, el('p', { className: 'message', textContent: texts.lightWhat })),
    refresh,
    progress(p) {
      status.textContent = progressText(p)
      status.classList.toggle('error', hasFailed(p))
    },
  }
}
