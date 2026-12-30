import type { House } from '../kern/schema.ts'
import { UserError } from './git.ts'
import type { ProjectStore } from './load.ts'
import { floorPlanPdf, SCALES } from './pdf.ts'
import type { SavedState, States } from './states.ts'
import { texts } from './texts.ts'

const labels = texts.plan

const describeState = ({ names, date, commit }: SavedState) =>
  labels.saved(names, new Date(date).toLocaleString('de-DE', { dateStyle: 'medium', timeStyle: 'short' }), commit.slice(0, 8))

/** The files as they are now, or the saved state they equal: then the house comes from that state, so both belong together. */
async function present(store: ProjectStore, states: States, variant: string): Promise<{ house: House; state: string }> {
  // Without git there are no states, but there can be a plan.
  const saved = await states.current(variant).catch(() => null)
  if (saved) return { house: await states.house(variant, saved.commit), state: describeState(saved) }
  const house = await store.readHouse(variant)
  if (!house.ok) throw new UserError(labels.invalid)
  return { house: house.value, state: labels.unsaved }
}

/** Floor plans of a variant, as it is now or in a saved state. */
export async function createPlan(store: ProjectStore, states: States, variant: string, commit: string | null, wanted: string): Promise<Buffer> {
  const scale = SCALES.find((s) => String(s) === wanted)
  if (!scale) throw new UserError(labels.scaleUnknown)
  if (!store.state.variants.some((v) => v.id === variant)) throw new UserError(texts.unknownVariant(variant))
  const { house, state } = commit
    ? { house: await states.house(variant, commit), state: describeState(await states.state(variant, commit)) }
    : await present(store, states, variant)
  const { name, confidential } = store.printed
  return floorPlanPdf(house, { project: name, variant, state, date: new Date(), confidential }, scale)
}
