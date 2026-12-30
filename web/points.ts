import { agenda, filterPoints, PRIORITIES, STATUSES, type Location, type Point } from '../kern/notes.ts'
import type { AppState, StoredPoint, StoredTalk } from '../server/load.ts'
import type { PointInput } from '../server/points.ts'
import { api } from './api.ts'
import { button, byId, el } from './dom.ts'
import { joinNames, splitNames } from './names.ts'
import type { Panel } from './panels.ts'
import { texts } from './texts.ts'

interface App {
  state(): AppState | null
  variant(): string | null
  /** The place where the viewer stands. */
  here(): Location | null
  /** False when the place does not exist in the variant shown. */
  visit(place: Location): boolean
  /** Fetches the project again. */
  reload(): Promise<void>
  /** Lets the user choose a place in the view; missing while that is not possible. */
  pin?(point: StoredPoint): void
  /** Whether the design shown has the place. */
  has?(place: Location): boolean
}

const field = (label: string, input: HTMLElement) => el('label', { className: 'field' }, el('span', { textContent: label }), input)
const option = (value: string, text: string, chosen: string) => new Option(text, value, false, value === chosen)

/** All contacts, spelled as they appear first. */
function contacts(state: AppState | null): string[] {
  const found = new Map<string, string>()
  for (const name of state?.points.flatMap((p) => p.mit) ?? []) if (!found.has(name.toLowerCase())) found.set(name.toLowerCase(), name)
  return [...found.values()].sort((a, b) => a.localeCompare(b, 'de'))
}

/** Shows the list for a meeting in the print dialog, which can also save it as a PDF. */
function print(project: string, contact: string, points: Point[]) {
  byId('print').replaceChildren(
    el('h1', { textContent: texts.agendaTitle(contact) }),
    el('p', { textContent: `${project} · ${texts.day(new Date())}` }),
    ...(points.length ? [] : [el('p', { textContent: texts.noPoints })]),
    ...points.map((p) =>
      el(
        'section',
        {},
        el('h2', { textContent: `${p.id} ${p.titel}` }),
        el('p', { textContent: [texts.priorities[p.prioritaet], texts.statuses[p.status], ...p.varianten.map(texts.variantNamed)].join(' · ') }),
        el('p', { className: 'text', textContent: p.text.trim() }),
      ),
    ),
  )
  // Only this list goes to the printer; without the class the browser's own printing shows the page.
  document.body.classList.add('printing')
  addEventListener('afterprint', () => document.body.classList.remove('printing'), { once: true })
  window.print()
}

export function pointsPanel(app: App): Panel & { edit(point: StoredPoint): void } {
  const contact = el('select')
  const status = el('select', {}, new Option(texts.stillOpen, 'open'), new Option(texts.all, ''), ...STATUSES.map((s) => new Option(texts.statuses[s], s)))
  const priority = el('select', {}, new Option(texts.anyPriority, ''), ...PRIORITIES.map((p) => new Option(texts.priorities[p], p)))
  contact.setAttribute('aria-label', texts.contact)
  status.setAttribute('aria-label', texts.status)
  priority.setAttribute('aria-label', texts.priority)
  for (const select of [contact, status, priority]) select.addEventListener('change', () => refresh())
  const message = el('p', { className: 'message' })
  message.setAttribute('role', 'status')
  const say = (text: string, error = false) => {
    message.textContent = text
    message.classList.toggle('error', error)
  }
  const forPrint = button(texts.printList, () => {
    const state = app.state()
    if (state && contact.value) print(state.name ?? '', contact.value, agenda(state.points, contact.value))
  })
  const list = el('ul', { className: 'states' })
  const overview = el('div', {},
    el('div', { className: 'row' }, contact, status, priority),
    el('div', { className: 'row' }, button(texts.newPoint, () => edit(null)), forPrint),
  )
  const form = el('form', { hidden: true })
  const body = el('div', {}, overview, form, message, list)

  function go(place: Location) {
    const found = app.visit(place)
    say(found ? '' : texts.placeMissing, !found)
  }

  /** The form stays as it is while files change; saving notices a conflict. */
  function edit(point: StoredPoint | null) {
    if (!form.hidden) return say(texts.pointOpen, true)
    let place: Location | null = point?.ort ?? null
    const title = el('input', { type: 'text', required: true, maxLength: 500, value: point?.titel ?? '' })
    const state = el('select', {}, ...STATUSES.map((s) => option(s, texts.statuses[s], point?.status ?? 'offen')))
    const urgency = el('select', {}, ...PRIORITIES.map((p) => option(p, texts.priorities[p], point?.prioritaet ?? 'mittel')))
    const known = el('datalist', { id: 'contacts' }, ...contacts(app.state()).map((c) => new Option(c)))
    const people = el('input', { type: 'text', required: true, value: joinNames(point?.mit ?? (contact.value ? [contact.value] : [])) })
    people.setAttribute('list', 'contacts')
    const variants = el('input', { type: 'text', value: joinNames(point?.varianten ?? [app.variant()].filter((v) => v !== null)) })
    const rules = el('input', { type: 'text', value: joinNames(point?.regeln ?? []) })
    const text = el('textarea', { rows: 8, value: point?.text ?? '' })
    const part = el('input', { type: 'text' })
    const where = el('span')
    const setPlace = (next: Location | null) => {
      place = next
      where.textContent = !next ? '' : !('bauteil' in next) ? texts.placeOf(next) : next.stelle ? texts.exactSpot : ''
      part.value = next && 'bauteil' in next ? next.bauteil : ''
    }
    part.addEventListener('change', () => setPlace(part.value.trim() ? { bauteil: part.value.trim() } : null))
    setPlace(place)

    const close = () => {
      form.hidden = true
      overview.hidden = list.hidden = false
      form.replaceChildren()
      refresh()
    }
    form.replaceChildren(
      el('h3', { textContent: point ? texts.pointNumber(point.id) : texts.newPoint }),
      field(texts.title, title), field(texts.contacts, people), known, field(texts.status, state), field(texts.priority, urgency),
      field(texts.variants, variants), field(texts.rules, rules), field(texts.part, part),
      el('div', { className: 'row' }, where, button(texts.placeHere, () => setPlace(app.here())), button(texts.noPlace, () => setPlace(null))),
      field(texts.text, text),
      el('div', { className: 'row' }, el('button', { type: 'submit', textContent: texts.save }), button(texts.cancel, () => {
        say('')
        close()
      })),
    )
    form.onsubmit = async (event) => {
      event.preventDefault()
      const input: PointInput = {
        titel: title.value, status: state.value as Point['status'], mit: splitNames(people.value), prioritaet: urgency.value as Point['prioritaet'],
        varianten: splitNames(variants.value), regeln: splitNames(rules.value), ort: place, text: text.value,
      }
      if (!input.titel.trim()) return say(texts.titleMissing, true)
      if (!input.mit.length) return say(texts.contactMissing, true)
      form.inert = true
      say(texts.working)
      try {
        const { id } = await api.savePoint(point?.file ?? null, point?.revision ?? null, input)
        await app.reload()
        close()
        say(texts.pointSaved(id))
      } catch (error) {
        say((error as Error).message, true)
      } finally {
        form.inert = false
      }
    }
    overview.hidden = list.hidden = true
    form.hidden = false
    say('')
    title.focus()
  }

  /** A place that this design lacks, unless the point is about other variants only. */
  function lost({ ort, varianten }: StoredPoint) {
    const variant = app.variant()
    return ort !== null && app.has?.(ort) === false && (!varianten.length || (variant !== null && varianten.includes(variant)))
  }

  function refresh() {
    const state = app.state()
    if (!form.hidden) return
    const chosen = contact.value
    contact.replaceChildren(new Option(texts.anyContact, ''), ...contacts(state).map((c) => option(c, c, chosen)))
    forPrint.disabled = !contact.value
    forPrint.title = contact.value ? '' : texts.chooseContact
    const points = filterPoints(state?.points ?? [], {
      ...(contact.value && { mit: contact.value }),
      ...(status.value && { status: status.value === 'open' ? ['offen', 'wartet'] : [status.value] }),
      ...(priority.value && { prioritaet: priority.value }),
    })
    list.replaceChildren(...(points.length ? points.map((p) => pointEntry(p, go, edit, app.pin, lost(p))) : [el('li', { textContent: texts.noPoints })]))
  }

  return { title: texts.points, body, refresh, edit }
}

function pointEntry(p: StoredPoint, go: (place: Location) => void, edit?: (p: StoredPoint) => void, pin?: (p: StoredPoint) => void, lost = false) {
  return el(
    'li',
    { className: `priority-${p.prioritaet}` },
    el('strong', { textContent: `${p.id} ${p.titel}` }),
    el('small', { textContent: [texts.statuses[p.status], texts.priorities[p.prioritaet], p.mit.join(', '), texts.since(p.angelegt)].join(' · ') }),
    p.varianten.length > 0 && el('small', { textContent: texts.linkedVariants(p.varianten) }),
    p.regeln.length > 0 && el('small', { textContent: texts.linkedRules(p.regeln) }),
    p.text.trim() !== '' && el('p', { className: 'text', textContent: p.text.trim() }),
    lost && el('p', { className: 'hint', textContent: texts.placeLost }),
    el(
      'div',
      { className: 'row' },
      p.ort && button(texts.goThere, () => go(p.ort!)),
      edit && button(texts.edit, () => edit(p), { disabled: !p.current, title: p.current ? '' : texts.faultyFile }),
      pin && button(texts.pinPoint, () => pin(p), { disabled: !p.current, title: p.current ? '' : texts.faultyFile }),
    ),
  )
}

export function talksPanel(app: App): Panel {
  const message = el('p', { className: 'message error' })
  message.setAttribute('role', 'status')
  const list = el('ul', { className: 'states' })
  const go = (place: Location) => (message.textContent = app.visit(place) ? '' : texts.placeMissing)
  const entry = (talk: StoredTalk, points: StoredPoint[]) =>
    el(
      'li',
      {},
      el('strong', { textContent: `${texts.dayOf(talk.datum)} · ${talk.mit.join(', ')}` }),
      talk.teilnehmer.length > 0 && el('small', { textContent: texts.people(talk.teilnehmer) }),
      talk.variante !== null && el('small', { textContent: texts.pair(talk.variante, talk.stand ?? texts.noState) }),
      talk.text.trim() !== '' && el('p', { className: 'text', textContent: talk.text.trim() }),
      talk.punkte.length > 0 &&
        el('ul', { className: 'states' }, ...talk.punkte.map((id) => {
          const point = points.find((p) => p.id === id)
          return point ? pointEntry(point, go) : el('li', { className: 'error', textContent: texts.unknownPoint(id) })
        })),
    )
  return {
    title: texts.talks,
    body: el('div', {}, message, list),
    refresh() {
      const { talks = [], points = [] } = app.state() ?? {}
      list.replaceChildren(...(talks.length ? talks.map((t) => entry(t, points)) : [el('li', { textContent: texts.noTalks })]))
    },
  }
}
