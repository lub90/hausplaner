import * as THREE from 'three'
import { describe, expect, it } from 'vitest'
import { chartsOf, type Charts, type MapKind } from './charts.ts'

const FINE: MapKind = { uv: 'uv2', width: 256, most: 100_000, ownOnly: true }
const box = (x: number, mark: object = {}) => {
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(3, 1, 2), new THREE.MeshStandardMaterial())
  mesh.position.x = x
  Object.assign(mesh.userData, mark)
  return mesh
}
const group = (...meshes: THREE.Mesh[]) => {
  const g = new THREE.Group().add(...meshes)
  g.updateMatrixWorld(true)
  return g
}
const uv = (mesh: THREE.Mesh, name: string) => [...mesh.geometry.getAttribute(name).array]

/** Largest distance between a corner and the measuring point its place in the map leads to. */
function farthest(mesh: THREE.Mesh, charts: Charts, name: string) {
  const [places, position] = [mesh.geometry.getAttribute(name), mesh.geometry.getAttribute('position')]
  return Math.max(...Array.from({ length: position.count }, (_, i) => {
    const [x, y] = [Math.round(places.getX(i) * charts.width - 0.5), Math.round(places.getY(i) * charts.height - 0.5)]
    const c = charts.charts.find((c) => x >= c.x && y >= c.y && x < c.x + c.columns && y < c.y + c.rows)!
    const at = (c.first + (y - c.y) * c.columns + x - c.x) * 3
    const corner = new THREE.Vector3().fromBufferAttribute(position, i).applyMatrix4(mesh.matrixWorld)
    return corner.distanceTo(new THREE.Vector3().fromArray(charts.points, at))
  }))
}

describe('a second, finer map', () => {
  it('has places of its own and leaves the first one alone', () => {
    const mesh = box(0)
    const g = group(mesh)
    const coarse = chartsOf(g, 0.5)
    const before = uv(mesh, 'uv1')
    const fine = chartsOf(g, 0.05, undefined, FINE)
    expect(fine.texels).toBeGreaterThan(50 * coarse.texels)
    expect(uv(mesh, 'uv1')).toEqual(before)
    expect(farthest(mesh, coarse, 'uv1')).toBeLessThan(0.02)
    expect(farthest(mesh, fine, 'uv2')).toBeLessThan(0.02)
  })
  it('has one common place for neighbours and things in the open', () => {
    const [own, neighbour, fence] = [box(0), box(10, { texel: 1 }), box(20, { open: true, blocks: false })]
    const { charts, openAt, width, height } = chartsOf(group(own, neighbour, fence), 0.5, undefined, FINE)
    expect(charts).toHaveLength(6)
    for (const mesh of [neighbour, fence]) {
      const places = uv(mesh, 'uv2')
      expect(places).toHaveLength(mesh.geometry.getAttribute('position').count * 2)
      places.forEach((v, i) => expect(v).toBeCloseTo(i % 2 ? (openAt.y + 1) / height : (openAt.x + 1) / width, 6))
    }
  })
  it('gets coarser instead of larger than allowed', () => {
    const long = new THREE.Mesh(new THREE.BoxGeometry(100, 3, 100), new THREE.MeshStandardMaterial())
    const { texels, charts } = chartsOf(group(long), 0.05, undefined, { ...FINE, most: 5000 })
    expect(texels).toBeLessThanOrEqual(5000)
    expect(texels).toBeGreaterThan(1000)
    const wide = chartsOf(group(long), 0.05, undefined, FINE)
    for (const c of [...charts, ...wide.charts]) expect(c.x + c.columns).toBeLessThan(FINE.width)
    expect(wide.texels).toBeLessThanOrEqual(FINE.most)
  })
})
