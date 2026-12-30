import * as THREE from 'three'
import { describe, expect, it, vi } from 'vitest'
import { PATTERNS, type Material } from '../kern/schema.ts'
import { Looks, TextureStore } from './looks.ts'
import { finishes, patternPicture } from './materials.ts'

const looks = new Looks(null, {}, new TextureStore())
const material = (change: Partial<Material> = {}): Material => ({ id: 'm', name: 'M', farbe: '#336699', muster: 'glatt', ...change })

describe('pattern', () => {
  const picture = (muster: Material['muster'], masse?: [number, number]) => patternPicture(muster, masse)!
  const value = (p: ReturnType<typeof picture>, x: number, y: number) => p.data[(Math.floor(y * p.height) * p.width + Math.floor(x * p.width)) * 4]!
  it('covers a whole number of boards, tiles or bricks', () => {
    expect(patternPicture('glatt')).toBeNull()
    expect(picture('fliesen', [0.6, 0.3]).size).toEqual([0.6, 0.3])
    expect(picture('ziegel', [0.25, 0.07]).size).toEqual([0.25, expect.closeTo(0.14, 9)])
    expect(picture('dielen', [2, 0.2]).size).toEqual([2, expect.closeTo(0.6, 9)])
  })
  it('has joints at the edges, in every second row of bricks in the middle', () => {
    const tile = picture('fliesen')
    expect(value(tile, 0, 0.5)).toBeLessThan(value(tile, 0.5, 0.5) * 0.85)
    expect(value(tile, 0.5, 0)).toBeLessThan(value(tile, 0.5, 0.5) * 0.85)
    const brick = picture('ziegel')
    expect(value(brick, 0, 0.25)).toBeLessThan(value(brick, 0.5, 0.25) * 0.85)
    expect(value(brick, 0.5, 0.75)).toBeLessThan(value(brick, 0.25, 0.75) * 0.85)
  })
  it('stays small for every size, and hardly changes the brightness', () => {
    for (const muster of PATTERNS.filter((p) => p !== 'glatt')) {
      for (const masse of [undefined, [10, 0.01], [0.01, 10], [0.01, 0.01]] as ([number, number] | undefined)[]) {
        const { data, width, height } = picture(muster, masse)
        expect(width * height).toBeLessThanOrEqual(512 * 512)
        expect(data).toHaveLength(width * height * 4)
      }
      const { data } = picture(muster)
      expect(data.filter((_, i) => i % 4 === 0).reduce((a, b) => a + b / 255, 0) / (data.length / 4)).toBeGreaterThan(0.85)
    }
  })
})

describe('finish', () => {
  it('has the colour of the material, also for the light it reflects', () => {
    const { material: made } = finishes([material({ muster: 'dielen' })], looks)('m')!
    expect(made.color.getHexString()).toBe('336699')
    expect((made.userData.reflects as THREE.Color).getHexString()).toBe('336699')
    expect(made.map).toBeInstanceOf(THREE.DataTexture)
    expect(finishes([material()], looks)('m')!.material.map).toBeNull()
  })
  it('is made once for each material, and not at all without one', () => {
    const get = finishes([material()], looks)
    expect(get('m')).toBe(get('m'))
    expect(get(undefined)).toBeUndefined()
  })
  it('draws the pattern only for surfaces that show it, not for furniture', () => {
    const map = vi.spyOn(THREE.DataTexture.prototype, 'needsUpdate', 'set')
    const finish = finishes([material({ muster: 'dielen' })], looks)('m')!
    expect(finish.plain.color.getHexString()).toBe('336699')
    expect(finish.plain).toBe(finish.plain)
    expect(map).not.toHaveBeenCalled()
    expect(finish.material.map).toBeInstanceOf(THREE.DataTexture)
    expect(finish.plain.map).toBeNull()
    map.mockRestore()
  })
  it('takes the size of the texture from the project', () => {
    const texture = { id: 't', bild: 't.jpg', breite: 2, hoehe: 3 }
    const own = new Looks({ texturen: [texture] } as any, {}, new TextureStore())
    expect(finishes([material({ textur: 't', muster: 'fliesen' })], own)('m')).toMatchObject({ size: [2, 3], material: { map: null } })
  })
})
