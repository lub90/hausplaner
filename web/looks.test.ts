import * as THREE from 'three'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { parseSurroundings } from '../kern/validate.ts'
import { Looks, TextureStore } from './looks.ts'

const spyOnLoader = () => vi.spyOn(THREE.TextureLoader.prototype, 'loadAsync')
let load: ReturnType<typeof spyOnLoader>
beforeEach(() => {
  load = spyOnLoader().mockImplementation(async () => new THREE.Texture<HTMLImageElement>())
})
afterEach(() => vi.restoreAllMocks())

const surroundings = () => {
  const result = parseSurroundings('{"format":1,"texturen":[{"id":"wiese","bild":"w.jpg","breite":3,"hoehe":2}]}')
  if (!result.ok) throw new Error('surroundings')
  return result.value
}

it('loads an address once per kind of repeat', async () => {
  const store = new TextureStore()
  const first = await store.get('/a', 'all')
  expect(await store.get('/a', 'all')).toBe(first)
  await store.get('/a', 'sideways')
  expect(load).toHaveBeenCalledTimes(2)
})

it.each([
  ['all', THREE.RepeatWrapping, THREE.RepeatWrapping],
  ['sideways', THREE.RepeatWrapping, THREE.ClampToEdgeWrapping],
  ['none', THREE.ClampToEdgeWrapping, THREE.ClampToEdgeWrapping],
] as const)('repeats an image: %s, and keeps it over redraws', async (repeat, wrapS, wrapT) => {
  expect(await new TextureStore().get('/a', repeat)).toMatchObject({ wrapS, wrapT, colorSpace: THREE.SRGBColorSpace, userData: { kept: true } })
})

it('tries a failed image again', async () => {
  const store = new TextureStore()
  load.mockRejectedValueOnce(new Error('weg'))
  await expect(store.get('/a', 'all')).rejects.toThrow('weg')
  await expect(store.get('/a', 'all')).resolves.toBeInstanceOf(THREE.Texture)
})

it('frees only images that are no longer used', async () => {
  const store = new TextureStore()
  const [a, b] = [await store.get('/a', 'all'), await store.get('/b', 'none')]
  const freed = [a, b].map((map) => vi.spyOn(map, 'dispose'))
  store.keepOnly(['/b'])
  await vi.waitFor(() => expect(freed[0]).toHaveBeenCalledOnce())
  expect(freed[1]).not.toHaveBeenCalled()
  expect(await store.get('/b', 'none')).toBe(b)
  expect(await store.get('/a', 'all')).not.toBe(a)
})

it('puts the image on the material when it is there', async () => {
  const { material, size } = new Looks(surroundings(), { wiese: '/w' }, new TextureStore()).dress({ textur: 'wiese', farbe: '#ff0000' }, 0)
  expect([material.map, material.color.getHex(), size]).toEqual([null, 0xff0000, [3, 2]])
  await vi.waitFor(() => expect(material.map).toBeInstanceOf(THREE.Texture))
  expect(material.color.getHex()).toBe(0xffffff)
})

it('says when an image has changed a material, because its shadow changes too', async () => {
  const seen: (THREE.Texture | null)[] = []
  const { material } = new Looks(surroundings(), { wiese: '/w' }, new TextureStore(), () => seen.push(material.map)).dress({ textur: 'wiese' }, 0)
  expect(seen).toEqual([])
  // three.js keeps a copy for the shadow, made without the image; only freeing the material drops it.
  let freed = 0
  material.addEventListener('dispose', () => freed++)
  await vi.waitFor(() => expect(seen).toHaveLength(1))
  expect(seen[0]).toBeInstanceOf(THREE.Texture)
  expect(freed).toBe(1)
})

it('keeps the plain colour when the image is missing or broken', async () => {
  const report = vi.spyOn(console, 'error').mockImplementation(() => {})
  load.mockRejectedValue(new Error('kaputt'))
  const broken = new Looks(surroundings(), { wiese: '/w' }, new TextureStore()).dress({ textur: 'wiese', farbe: '#ff0000' }, 0)
  await vi.waitFor(() => expect(report).toHaveBeenCalled())
  const missing = new Looks(surroundings(), {}, new TextureStore()).dress({ textur: 'wiese' }, 0x00ff00)
  expect([broken.material.map, broken.material.color.getHex()]).toEqual([null, 0xff0000])
  expect([missing.material.map, missing.material.color.getHex()]).toEqual([null, 0x00ff00])
})
