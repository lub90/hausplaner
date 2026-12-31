import * as THREE from 'three'
import { expect, it, vi } from 'vitest'
import type { FromWorker, ToWorker } from './bakeworker.ts'
import { chartsOf } from './charts.ts'
import type { Glow } from './glow.ts'

it('lights with the lamps it is sent', async () => {
  const answers: FromWorker[] = []
  const port = { onmessage: (_: { data: ToWorker }) => {}, postMessage: (message: FromWorker) => void answers.push(message) }
  vi.resetModules()
  vi.stubGlobal('self', port)
  await import('./bakeworker.ts')
  vi.unstubAllGlobals()
  const group = new THREE.Group().add(new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshStandardMaterial()))
  group.updateMatrixWorld(true)
  const charts = chartsOf(group, 0.5)
  const lamp: Glow = { at: [0, 2, 0], side: [1, 0, 0], front: [0, 0, 1], width: 0.1, depth: 0.1, height: 0.1, round: true, faces: ['below'], klm: 1, colour: [1, 1, 1] }
  for (const lamps of [[lamp], undefined]) {
    port.onmessage({ data: { charts, light: { kind: 'bewoelkt', position: null, ground: 0.2, pits: [], ...(lamps && { lamps }) } } })
    port.onmessage({ data: { id: 1, job: { kind: 'lamps', from: 0, to: charts.texels } } })
  }
  const [lit, dark] = answers.map((a) => Math.max(...(a as { result: Float32Array }).result))
  expect(lit).toBeGreaterThan(0.05)
  expect(dark).toBe(0)
})

it('answers every job, says so when one fails, and goes on after that', async () => {
  const answers: FromWorker[] = []
  const port = { onmessage: (_: { data: ToWorker }) => {}, postMessage: (message: FromWorker) => void answers.push(message) }
  vi.resetModules()
  vi.stubGlobal('self', port)
  await import('./bakeworker.ts')
  vi.unstubAllGlobals()
  const group = new THREE.Group().add(new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshStandardMaterial()))
  group.updateMatrixWorld(true)
  port.onmessage({ data: { charts: chartsOf(group, 0.5), light: { kind: 'bewoelkt', position: null, ground: 0.2, pits: [] } } })
  const corners = (points: Float32Array) => ({ kind: 'corners', points, normals: Float32Array.of(0, 1, 0), rays: 8 }) as const
  const good = corners(Float32Array.of(0, 0.501, 0))
  port.onmessage({ data: { id: 1, job: good } })
  expect(() => port.onmessage({ data: { id: 2, job: corners(null!) } })).not.toThrow()
  port.onmessage({ data: { id: 3, job: good } })
  expect(answers).toEqual([{ id: 1, result: Float32Array.of(1) }, { id: 2, error: expect.any(String) }, { id: 3, result: Float32Array.of(1) }])
})
