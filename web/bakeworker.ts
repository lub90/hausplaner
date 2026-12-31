import { Bake } from './bake.ts'
import type { Charts } from './charts.ts'
import { answer, outsideOf, type Job, type Light } from './rounds.ts'

// Calculates light in the background, so that one can keep walking.

export type ToWorker = { charts: Charts; light: Light } | { id: number; job: Job }
export type FromWorker = { id: number; result: Float32Array | Uint8Array } | { id: number; error: string }

let bake: Bake | null = null
const port = self as unknown as { onmessage: (event: MessageEvent<ToWorker>) => void; postMessage(message: FromWorker, transfer?: Transferable[]): void }
port.onmessage = ({ data }) => {
  if ('charts' in data) {
    bake = new Bake(data.charts, outsideOf(data.light), data.light.lamps)
    return
  }
  try {
    const result = answer(bake!, data.job)
    port.postMessage({ id: data.id, result }, [result.buffer])
  } catch (error) {
    port.postMessage({ id: data.id, error: String(error) })
  }
}
