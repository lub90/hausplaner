import * as THREE from 'three'
import { describe, expect, it, vi } from 'vitest'
import { DAY, LAMPS, builtOf, fake, midnight, noon, start, useFakeWorkers, worldOf } from './testdaylight.ts'
import type { Built } from './scene.ts'

useFakeWorkers()
const lampen = [{ id: 'steh', name: 'S', art: 'stehlampe', ort: [8, 3], lumen: 800 }, { id: 'pendel', name: 'P', art: 'pendel', ort: [5, 3], lumen: 400 }]
const world = worldOf((h) => (h.geschosse[0].lampen = lampen))
const built = () => builtOf(world)

const materials = ({ group }: Built, lamps: boolean) => {
  const found: THREE.MeshStandardMaterial[] = []
  group.traverse((part) => {
    if (part instanceof THREE.Mesh && Boolean(part.userData.lamp?.shines) === lamps) for (const m of [part.material].flat()) if (m instanceof THREE.MeshStandardMaterial) found.push(m)
  })
  return found
}
/** Light the picture shows on most points of the house. */
const shown = (scene: Built) => {
  const { data } = materials(scene, false)[0]!.lightMap!.image as { data: Uint16Array }
  const counts = new Map<number, number>()
  for (let i = 0; i < data.length; i += 4) if (data.length === 4 || data[i + 3]) counts.set(data[i]!, (counts.get(data[i]!) ?? 0) + 1)
  return THREE.DataUtils.fromHalfFloat([...counts].sort((a, b) => b[1] - a[1])[0]![0])
}
const shine = (scene: Built) => materials(scene, true).map((m) => m.emissiveIntensity > 0)
const jobs = (lamps: boolean) => fake.jobs.filter((j) => j.lamps === lamps && j.job.kind === 'gather').length

describe('daylight and lamps', () => {
  it('add up, and the switch works at once in both directions without calculating again', async () => {
    const { day, done } = start()
    const scene = built()
    day.show(world, scene, 'bewoelkt', noon)
    expect(shine(scene)).toEqual([true, true])
    await done()
    expect(shown(scene)).toBeCloseTo(DAY + LAMPS, 3)
    const count = fake.jobs.length
    day.switchLamps(false)
    expect([shown(scene), shine(scene)]).toEqual([expect.closeTo(DAY, 3), [false, false]])
    await done(2)
    day.switchLamps(true)
    expect([shown(scene), shine(scene)]).toEqual([expect.closeTo(DAY + LAMPS, 3), [true, true]])
    await done(3)
    expect(fake.jobs).toHaveLength(count)
  })
  it('start with daylight; the share covers both and never falls', async () => {
    const { day, seen, done } = start()
    day.show(world, built(), 'sonnig', noon)
    await done()
    const order = fake.jobs.filter((j) => j.job.kind === 'gather').map((j) => j.lamps)
    expect(order).toEqual([...order].sort())
    expect(new Set(order).size).toBe(2)
    const shares = seen.map((p) => p.share)
    expect([shares[0], shares.at(-1)]).toEqual([0, 1])
    expect([...shares].sort((a, b) => a - b)).toEqual(shares)
    expect(seen[0]).toMatchObject({ kind: 'preview', sun: true })
    expect(seen.slice(0, -1).every((p) => p.kind !== 'done' && p.share < 1)).toBe(true)
  })
  it('keep the lamplight when only date, time or sky change', async () => {
    const { day, done } = start()
    const scene = built()
    day.show(world, scene, 'bewoelkt', noon)
    await done()
    const count = jobs(true)
    day.show(world, scene, 'sonnig', { altitude: 10, azimuth: 90 })
    await done(2)
    expect([jobs(true), shown(scene)]).toEqual([count, expect.closeTo(DAY + LAMPS, 3)])
    // At night nothing is left to do.
    day.show(world, scene, 'sonnig', midnight)
    await done(3)
    expect([jobs(true), shown(scene)]).toEqual([count, expect.closeTo(LAMPS, 3)])
  })
  it('calculate the lamps anew for another house', async () => {
    const { day, done } = start()
    day.show(world, built(), 'bewoelkt', midnight)
    await done()
    const count = jobs(true)
    fake.lamps = 'silent'
    const next = built()
    day.show(world, next, 'bewoelkt', midnight)
    expect(shown(next)).not.toBeCloseTo(LAMPS, 3)
    fake.lamps = 'ok'
    day.show(world, next, 'bewoelkt', midnight)
    await done(2)
    expect(jobs(true)).toBe(2 * count)
  })
})

describe('switched off', () => {
  it('lamps cost nothing, and daylight is not calculated again when they go on', async () => {
    const { day, done } = start()
    const scene = built()
    day.switchLamps(false)
    day.show(world, scene, 'bewoelkt', noon)
    expect(shine(scene)).toEqual([false, false])
    await done()
    expect([jobs(true), shown(scene)]).toEqual([0, expect.closeTo(DAY, 3)])
    const count = jobs(false)
    day.switchLamps(true)
    await done(2)
    expect([jobs(false), shown(scene)]).toEqual([count, expect.closeTo(DAY + LAMPS, 3)])
  })
  it('it is dark at night, and finished at once', () => {
    const { day, seen } = start()
    const scene = built()
    day.switchLamps(false)
    day.show(world, scene, 'sonnig', midnight)
    expect(seen).toEqual([{ kind: 'done', share: 1 }])
    expect([shown(scene), fake.jobs.length]).toEqual([0, 0])
  })
  it('while the lamps are calculated, that ends at once and daylight stays', async () => {
    const { day, done } = start()
    const scene = built()
    fake.lamps = 'silent'
    day.show(world, scene, 'bewoelkt', noon)
    await vi.waitFor(() => expect(fake.jobs.some((j) => j.lamps)).toBe(true), 20_000)
    day.switchLamps(false)
    expect(fake.workers.every((w) => w.ended)).toBe(true)
    await done()
    expect(shown(scene)).toBeCloseTo(DAY, 3)
    fake.lamps = 'ok'
    day.switchLamps(true)
    await done(2)
    expect(shown(scene)).toBeCloseTo(DAY + LAMPS, 3)
  })
  it('while daylight is calculated, that goes on', async () => {
    const { day, done } = start()
    const scene = built()
    day.show(world, scene, 'bewoelkt', noon)
    await vi.waitFor(() => expect(fake.jobs.length).toBeGreaterThan(0), 20_000)
    day.switchLamps(false)
    expect(fake.workers.some((w) => w.ended)).toBe(false)
    await done()
    expect([jobs(true), shown(scene)]).toEqual([0, expect.closeTo(DAY, 3)])
  })
})

describe('at night', () => {
  it('an even light shows until that of the lamps is there', async () => {
    const { day, seen, done } = start()
    const scene = built()
    day.show(world, scene, 'sonnig', midnight)
    expect(shown(scene)).toBeGreaterThan(0)
    expect(seen).toEqual([{ kind: 'preview', share: 0, sun: false }])
    await done()
    expect([shown(scene), jobs(false)]).toEqual([expect.closeTo(LAMPS, 3), 0])
    // Corner shadows belong to it as well.
    expect(fake.jobs.some((j) => j.job.kind === 'corners')).toBe(true)
    expect(materials(scene, false)[0]!.aoMap).not.toBeNull()
  })
  it('a house without lamps and rooms stays dark, and is finished at once', () => {
    const { day, seen } = start()
    const empty = worldOf()
    const scene = builtOf(empty)
    day.show(empty, scene, 'sonnig', midnight)
    expect([seen, shown(scene)]).toEqual([[{ kind: 'done', share: 1 }], 0])
  })
})

describe('failure', () => {
  it('of the lamps leaves finished daylight, says so, and is tried again with the next change', async () => {
    const { day, seen, done } = start()
    const scene = built()
    fake.lamps = 'fail'
    day.show(world, scene, 'bewoelkt', noon)
    await vi.waitFor(() => expect(seen.at(-1)).toEqual({ kind: 'failed', share: 0, lamps: true }), 20_000)
    expect(shown(scene)).toBeCloseTo(DAY, 3)
    // Switched off nothing is missing.
    day.switchLamps(false)
    expect(seen.at(-1)).toEqual({ kind: 'done', share: 1 })
    day.switchLamps(true)
    expect(seen.at(-1)).toEqual({ kind: 'failed', share: 0, lamps: true })
    fake.lamps = 'ok'
    day.show(world, scene, 'sonnig', noon)
    await done(2)
    expect(shown(scene)).toBeCloseTo(DAY + LAMPS, 3)
  })
  it('of daylight ends the calculation, whatever the switch does', async () => {
    const { day, seen } = start()
    fake.day = 'fail'
    day.show(world, built(), 'bewoelkt', noon)
    await vi.waitFor(() => expect(seen.at(-1)).toEqual({ kind: 'failed', share: 0 }), 20_000)
    day.switchLamps(false)
    day.switchLamps(true)
    expect(seen.at(-1)).toEqual({ kind: 'failed', share: 0 })
    expect(jobs(true)).toBe(0)
  })
})

it('lets the eye get used to lamplight only while lamps are on', () => {
  const { day, view } = start()
  day.show(world, built(), 'sonnig', midnight)
  day.look(false, 60)
  const lit = view.toneMappingExposure
  day.switchLamps(false)
  day.look(false, 60)
  expect(view.toneMappingExposure).toBeCloseTo(3, 6)
  expect(lit).toBeGreaterThan(6)
})
