import * as THREE from 'three'
import { expect, it, vi } from 'vitest'
import { cornerCharts } from './corners.ts'
import { builtOf, fake, noon, start, useFakeWorkers, worldOf } from './testdaylight.ts'

useFakeWorkers()
const world = worldOf()
const built = () => builtOf(world)
const corners = () => fake.jobs.filter(({ job: j }) => j.kind === 'corners').length
const maps = (group: THREE.Object3D) => {
  const found = new Set<THREE.Texture | null>()
  group.traverse((part) => {
    if (part instanceof THREE.Mesh) for (const m of [part.material].flat()) if (m instanceof THREE.MeshStandardMaterial) found.add(m.aoMap)
  })
  return [...found]
}

it('calculates corner shadows once for a house, whatever the light does', async () => {
  const { day, done } = start()
  const scene = built()
  day.show(world, scene, 'sonnig', noon)
  await done()
  const count = corners()
  expect(count).toBeGreaterThan(1)
  const [map, ...more] = maps(scene.group)
  expect(more).toEqual([])
  expect(map?.channel).toBe(2)
  // Handed to the graphics card.
  expect(map!.version).toBeGreaterThan(0)
  // The ground has no shadows of its own, but the same kind of material: it looks at a white place, with white ones around.
  const { data, width } = map!.image as { data: Uint8Array; width: number }
  expect(data).toContain(128)
  const { openAt } = cornerCharts(built().group)
  expect(scene.grounds.length).toBeGreaterThan(0)
  for (const { geometry } of scene.grounds) {
    const uv = geometry.getAttribute('uv2')
    for (let i = 0; i < uv.count; i++) {
      const [x, y] = [uv.getX(i) * width, uv.getY(i) * (data.length / width)].map(Math.round) as [number, number]
      expect([x, y]).toEqual([openAt.x + 1, openAt.y + 1])
      expect([[-1, -1], [0, -1], [-1, 0], [0, 0]].map(([dx, dy]) => data[(y + dy!) * width + x + dx!])).toEqual([255, 255, 255, 255])
    }
  }
  day.show(world, scene, 'bewoelkt', noon)
  await done(2)
  expect(corners()).toBe(count)
  expect(maps(scene.group)).toEqual([map])
  // By night as well.
  day.show(world, scene, 'sonnig', { altitude: -10, azimuth: 0 })
  expect(maps(scene.group)).toEqual([map])
})

it('does not bring the shadows of an old house to a new one', async () => {
  const { day, done } = start()
  const [old, next] = [built(), built()]
  day.show(world, old, 'bewoelkt', noon)
  await done()
  const [before] = maps(old.group)
  const freed = vi.fn()
  before!.addEventListener('dispose', freed)
  // Some materials are the same for all houses.
  fake.corners = 'silent'
  day.show(world, next, 'bewoelkt', noon)
  expect(maps(next.group)).toEqual([null])
  expect(freed).toHaveBeenCalledOnce()
  // Stopped on the way by another sky.
  const asked = corners()
  await vi.waitFor(() => expect(corners()).toBeGreaterThan(asked), 20_000)
  fake.corners = 'ok'
  day.show(world, next, 'sonnig', noon)
  await done(2)
  const [map, ...more] = maps(next.group)
  expect(more).toEqual([])
  expect(map).not.toBeNull()
  expect(map).not.toBe(before)
})

it('keeps what is calculated when the sky changes on the way, and ends the old workers', async () => {
  const { day, done } = start()
  const scene = built()
  const points = () => fake.jobs.flatMap(({ job: j }) => (j.kind === 'corners' ? [j.points.length / 3] : []))
  const sum = (list: number[]) => list.reduce((a, b) => a + b, 0)
  const total = sum([...cornerCharts(built().group).covered])
  fake.answers = 3
  day.show(world, scene, 'bewoelkt', noon)
  await vi.waitFor(() => expect(fake.delivered).toBe(3), 20_000)
  // The three are put in their place, and as many new jobs are out.
  await new Promise((resolve) => setTimeout(resolve))
  const answered = sum(points().slice(0, 3))
  const [asked, old] = [points().length, [...fake.workers]]
  expect(old.some((w) => w.ended)).toBe(false)
  fake.answers = Infinity
  day.show(world, scene, 'sonnig', noon)
  expect(old.every((w) => w.ended)).toBe(true)
  await done()
  expect(sum(points().slice(asked))).toBe(total - answered)
})

it('finishes the light without corner shadows when they fail, and says so', async () => {
  const { day, done, seen } = start()
  const scene = built()
  fake.corners = 'fail'
  day.show(world, scene, 'bewoelkt', noon)
  await done()
  expect(seen.at(-1)).toEqual({ kind: 'done', share: 1, corners: 'failed' })
  expect(seen.some((p) => p.kind === 'failed')).toBe(false)
  expect(maps(scene.group)).toEqual([null])
})
