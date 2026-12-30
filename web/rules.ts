import { checkState, type Outcome, type RuleResult } from '../kern/rules.ts'
import type { World } from '../kern/walk.ts'
import type { AppState } from '../server/load.ts'
import { el } from './dom.ts'
import type { Panel } from './panels.ts'
import { texts } from './texts.ts'

/** What needs attention comes first. */
const ORDER: Outcome[] = ['verletzt', 'warnung', 'unklar', 'eingehalten', 'hinweis']

function entry(r: RuleResult) {
  return el(
    'li',
    { className: `rule-${r.outcome}` },
    el('strong', { textContent: r.title }),
    el('small', { textContent: [texts.outcomes[r.outcome], r.id, texts.ruleStatuses[r.status]].join(' · ') }),
    r.measured !== null &&
      el(
        'dl',
        {},
        el('dt', { textContent: r.measured }),
        el('dd', { textContent: r.valueText ?? texts.unknownValue }),
        el('dt', { textContent: texts.required }),
        el('dd', { textContent: r.requiredText ?? '' }),
        ...(r.deviationText ? [el('dt', { textContent: texts.deviation }), el('dd', { textContent: r.deviationText })] : []),
      ),
    r.text !== null && el('p', { className: 'text', textContent: r.text }),
    ...r.reasons.map((reason) => el('p', { className: 'hint', textContent: reason })),
    el('small', { textContent: texts.ruleSource(r.source, r.file) }),
  )
}

/** Results for the house on screen, also for an old state. */
export function rulesPanel(app: { state(): AppState | null; world(): World | null }): Panel {
  const set = el('p', { className: 'message' })
  const summary = el('p', { className: 'message' })
  summary.setAttribute('role', 'status')
  const outdated = el('p', { className: 'message', textContent: texts.rulesOutdated, hidden: true })
  const list = el('ul', { className: 'states' })
  return {
    title: texts.ruleCheck,
    body: el('div', {}, set, outdated, summary, list, el('p', { className: 'message', textContent: texts.noLegalAdvice })),
    refresh() {
      const [state, world] = [app.state(), app.world()]
      if (!state) return
      outdated.hidden = state.problems.length === 0
      set.textContent = state.ruleSet ? texts.ruleSetUsed(state.ruleSet.name, state.ruleSet.area, state.ruleSet.version) : texts.noRuleSet(state.knownRuleSets)
      if (!world?.house) {
        summary.textContent = texts.nothingToCheck
        list.replaceChildren()
        return
      }
      const results = checkState(world, state)
      summary.textContent = results.length
        ? ORDER.map((o) => [results.filter((r) => r.outcome === o).length, texts.outcomes[o]] as const).filter(([n]) => n).map(([n, name]) => `${n} × ${name}`).join(', ')
        : texts.noRules
      list.replaceChildren(...ORDER.flatMap((o) => results.filter((r) => r.outcome === o)).map(entry))
    },
  }
}
