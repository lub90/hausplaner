import { compareHouses, type Difference } from '../kern/compare.ts'
import { compareAreas, livingAreas } from '../kern/living.ts'
import { checkState, compareResults } from '../kern/rules.ts'
import type { House } from '../kern/schema.ts'
import { createWorld } from '../kern/walk.ts'
import type { AppState } from '../server/load.ts'
import type { SavedState } from '../server/states.ts'
import { api } from './api.ts'
import { button, el } from './dom.ts'
import type { Panel } from './panels.ts'
import { stateLabel, type ViewedState } from './states.ts'
import { texts } from './texts.ts'

/** Chosen in the list of states for the design as it is on disk. */
const NOW = ''

interface Side {
  variant: string
  commit: string
  label: string
  house: House
}

/** One of the two pairs of variant and state. */
class Chooser {
  readonly element: HTMLElement
  readonly #variant = el('select')
  readonly #state = el('select')
  #states: SavedState[] = []
  #loaded: string | null = null
  #problem: string | null = null
  /** What to tell the user about the choice. */
  notice: string | null = null

  constructor(name: string, changed: () => void) {
    this.#variant.setAttribute('aria-label', texts.variantOf(name))
    this.#state.setAttribute('aria-label', texts.stateOf(name))
    this.element = el('div', { className: 'row' }, el('strong', { textContent: name }), this.#variant, this.#state)
    this.#variant.addEventListener('change', () => {
      this.#state.value = NOW
      changed()
    })
    this.#state.addEventListener('change', changed)
  }

  /** Offers what exists now and keeps the choice as far as possible. */
  async update(ids: string[], fallback: string | null, states: (variant: string) => Promise<SavedState[]>, newest = false) {
    const before = this.#variant.value
    const variant = ids.includes(before) ? before : (fallback ?? ids[0] ?? '')
    if (before === variant) this.notice = null
    else if (before) this.notice = texts.variantGone(before, variant)
    this.#variant.replaceChildren(...ids.map((id) => new Option(id, id, id === variant, id === variant)))
    let found: SavedState[] = []
    let problem: string | null = null
    try {
      if (variant) found = await states(variant)
    } catch (error) {
      problem = (error as Error).message
    }
    // Someone chose another variant meanwhile; its own update follows.
    if (this.#variant.value !== variant) return
    this.#problem = problem
    const keep = this.#loaded === variant ? this.#state.value : null
    // A chosen state stays chosen, even when it is missing in the list or the list is missing.
    const chosen = keep ? this.#states.find((s) => s.commit === keep) : undefined
    this.#states = chosen && !found.some((s) => s.commit === keep) ? [...found, chosen] : found
    const wanted = keep ?? (newest ? this.#states[0]?.commit : undefined) ?? NOW
    this.#loaded = variant
    this.#state.replaceChildren(
      new Option(texts.now, NOW),
      ...this.#states.map((s) => new Option(s.names.length ? `${stateLabel(s)} (${texts.date(s.date)})` : stateLabel(s), s.commit)),
    )
    this.#state.value = this.#states.some((s) => s.commit === wanted) ? wanted : NOW
  }

  async read(state: AppState): Promise<Side> {
    const [variant, commit] = [this.#variant.value, this.#state.value]
    const current = state.variants.find((v) => v.id === variant)
    if (!current) throw new Error(texts.nothingToCompare)
    if (commit) {
      // Without a repository only the current designs can be compared; that needs no list.
      if (this.#problem) throw new Error(this.#problem)
      const saved = this.#states.find((s) => s.commit === commit)!
      return { variant, commit, label: texts.pair(variant, stateLabel(saved)), house: await api.house(variant, commit) }
    }
    if (!current.current || !current.house) throw new Error(texts.currentInvalid(variant))
    return { variant, commit, label: texts.pair(variant, texts.now), house: current.house }
  }
}

function entry({ change, kind, id, name, storey, fields }: Difference) {
  const value = ({ before, after }: Difference['fields'][number]) =>
    before === null ? after! : after === null ? before : `${before} → ${after}`
  return el(
    'li',
    { className: change },
    el('strong', { textContent: `${kind} ${name && name !== id ? `${name} (${id})` : id}` }),
    el('small', { textContent: [texts.changes[change], storey].filter(Boolean).join(' · ') }),
    el('dl', {}, ...fields.flatMap((f) => [el('dt', { textContent: f.label }), el('dd', { textContent: value(f) })])),
  )
}

const changeList = (title: string, changes: { title: string; before: string; after: string }[]): HTMLElement[] =>
  changes.length
    ? [el('h3', { textContent: title }), el('dl', {}, ...changes.flatMap((c) => [el('dt', { textContent: c.title }), el('dd', { textContent: `${c.before} → ${c.after}` })]))]
    : []

/** Both sides with today's share for terraces. */
function areaChanges(state: AppState, before: House, after: House): HTMLElement[] {
  return changeList(texts.areaChanges, compareAreas(livingAreas(before, state.terraceShare), livingAreas(after, state.terraceShare)))
}

/** Rules that come out differently on today's plot. */
function ruleChanges(state: AppState, before: House, after: House): HTMLElement[] {
  if (!state.plot) return []
  const [was, now] = [before, after].map((house) => checkState(createWorld(state.plot!, house), state)) as [ReturnType<typeof checkState>, ReturnType<typeof checkState>]
  return changeList(texts.ruleChanges, compareResults(was, now))
}

export function comparePanel(
  app: { state(): AppState | null; variant(): string | null; view(side: ViewedState | null): void; viewed(): ViewedState | null },
): Panel {
  const message = el('p', { className: 'message' })
  message.setAttribute('role', 'status')
  const list = el('ul', { className: 'states' })
  const results = el('div')
  const before = new Chooser(texts.before, () => refresh())
  const after = new Chooser(texts.after, () => refresh())
  let sides: [Side, Side] | null = null
  const show = (index: 0 | 1) => {
    if (!sides) return
    app.view({ ...sides[index], comparing: index })
    mark()
  }
  const switches = [button(texts.showBefore, () => show(0)), button(texts.showAfter, () => show(1))]
  for (const toggle of switches) toggle.disabled = true
  const body = el('div', {}, before.element, after.element, el('div', { className: 'row' }, ...switches), message, results, list)

  function mark() {
    const shown = app.viewed()?.comparing
    for (const [i, toggle] of switches.entries()) {
      toggle.disabled = sides === null
      toggle.setAttribute('aria-pressed', String(shown === i))
    }
  }

  let asked = 0
  async function refresh() {
    const turn = ++asked
    const state = app.state()
    if (!state) return
    const ids = state.variants.map((v) => v.id)
    // Both sides usually ask for the same variant.
    const asking = new Map<string, Promise<SavedState[]>>()
    const states = (variant: string) => {
      const answer = asking.get(variant) ?? api.states(variant).then((r) => r.states)
      asking.set(variant, answer)
      return answer
    }
    if (!sides) message.textContent = texts.working
    // To begin with: the newest saved state against the design as it is now.
    await Promise.all([before.update(ids, app.variant(), states, true), after.update(ids, app.variant(), states)])
    if (turn !== asked) return
    try {
      const read: [Side, Side] = await Promise.all([before.read(state), after.read(state)])
      // Only the newest question counts.
      if (turn !== asked) return
      sides = read
      const differences = compareHouses(sides[0].house, sides[1].house)
      const count = differences.length ? texts.differences(differences.length) : texts.noDifferences
      message.textContent = [before.notice, after.notice, count].filter(Boolean).join(' ')
      message.classList.remove('error')
      list.replaceChildren(...differences.map(entry))
      results.replaceChildren(...areaChanges(state, sides[0].house, sides[1].house), ...ruleChanges(state, sides[0].house, sides[1].house))
    } catch (error) {
      if (turn !== asked) return
      sides = null
      message.textContent = (error as Error).message
      message.classList.add('error')
      list.replaceChildren()
      results.replaceChildren()
    }
    mark()
    const shown = app.viewed()?.comparing
    // The choice or a file may have changed while one side is on screen.
    if (shown !== undefined) {
      const side = sides?.[shown] ?? null
      const now = app.viewed()!
      if (!side) app.view(null)
      else if (side.house !== now.house && (side.variant !== now.variant || side.commit !== now.commit || !side.commit)) show(shown)
    }
  }

  return { title: texts.compare, body, refresh, close: () => app.viewed()?.comparing !== undefined && app.view(null) }
}
