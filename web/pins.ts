import * as THREE from 'three'
import type { Location } from '../kern/notes.ts'
import { pinTo, spotOf } from '../kern/pins.ts'
import type { World } from '../kern/walk.ts'
import type { StoredPoint } from '../server/load.ts'
import { Aim } from './aim.ts'
import { toView, type Built } from './scene.ts'

// Notes as icons in the 3D view. They take no part in the light and hide behind everything but glass.

/** Size in metres, and its limits on screen in pixels. */
const [SIZE, LEAST, MOST] = [0.2, 20, 44]
/** Notes nearer to each other than this hang side by side. */
const SAME = 0.05
/** Space between icons side by side, in icons. */
const STEP = 1.1
/** Distance kept from a surface in the air. */
const BEFORE = 0.05

const COLOURS = { hoch: '#ff8a73', mittel: '#ffd84d', niedrig: '#8ec5ff' }

/** Height of an icon at a distance of 1. `pixel` is that of one pixel there. */
export const iconSize = (distance: number, pixel: number) => Math.min(MOST * pixel, Math.max(LEAST * pixel, SIZE / distance))

/** A sticky note with a folded corner. */
function draw(colour: string): THREE.CanvasTexture {
  const canvas = document.createElement('canvas')
  canvas.width = canvas.height = 128
  const c = canvas.getContext('2d')!
  const shape = (...corners: [number, number][]) => {
    c.beginPath()
    corners.forEach(([x, y], i) => (i ? c.lineTo(x, y) : c.moveTo(x, y)))
    c.closePath()
  }
  c.lineJoin = 'round'
  c.lineWidth = 8
  c.strokeStyle = '#14181c'
  shape([10, 10], [118, 10], [118, 82], [82, 118], [10, 118])
  c.fillStyle = colour
  c.fill()
  c.stroke()
  shape([118, 82], [82, 82], [82, 118])
  c.fillStyle = '#ffffff'
  c.fill()
  c.stroke()
  for (const [y, to] of [[38, 98], [60, 98], [82, 64]] as const) {
    c.beginPath()
    c.moveTo(30, y)
    c.lineTo(to, y)
    c.stroke()
  }
  const texture = new THREE.CanvasTexture(canvas)
  texture.colorSpace = THREE.SRGBColorSpace
  return texture
}

interface Icon {
  point: StoredPoint
  sprite: THREE.Sprite
  /** Icons it is shifted to the right. */
  shift: number
}

export interface Target {
  /** Id of the element; null in the air and outside the house. */
  part: string | null
  point: THREE.Vector3
  ort: Location
}

export class Pins {
  visible = true
  readonly #canvas: HTMLCanvasElement
  readonly #camera: THREE.PerspectiveCamera
  readonly #group = new THREE.Group()
  readonly #materials = new Map<string, THREE.SpriteMaterial>()
  #icons: Icon[] = []
  #preview: THREE.Sprite | null = null
  #world: World | null = null
  #built: Built | null = null
  /** Made on first use: a project may have no notes. */
  #aim: Aim | null = null
  #last = ''

  constructor(canvas: HTMLCanvasElement, scene: THREE.Scene, camera: THREE.PerspectiveCamera) {
    this.#canvas = canvas
    this.#camera = camera
    scene.add(this.#group)
  }

  /** Another scene. The notes have to be shown anew afterwards. */
  use(world: World, built: Built) {
    this.#aim?.dispose()
    this.#aim = null
    this.#world = world
    this.#built = built
    this.preview(null)
    this.show([])
  }

  show(points: StoredPoint[]) {
    this.#last = ''
    for (const { sprite } of this.#icons) sprite.removeFromParent()
    const places: { at: THREE.Vector3; points: StoredPoint[] }[] = []
    for (const point of points) {
      const spot = this.#world && point.ort && spotOf(this.#world, point.ort)
      if (!spot) continue
      const at = toView(spot)
      const near = places.find((p) => p.at.distanceTo(at) < SAME)
      if (near) near.points.push(point)
      else places.push({ at, points: [point] })
    }
    this.#icons = places.flatMap(({ at, points: here }) =>
      here.map((point, i) => {
        const shift = (i - (here.length - 1) / 2) * STEP
        const sprite = new THREE.Sprite(this.#material(point.prioritaet, 1))
        sprite.position.copy(at)
        sprite.center.set(0.5 - shift, 0.5)
        sprite.renderOrder = 10
        this.#group.add(sprite)
        return { point, sprite, shift }
      }),
    )
  }

  #material(priority: StoredPoint['prioritaet'], opacity: number) {
    const key = `${priority} ${opacity}`
    const material =
      this.#materials.get(key) ??
      new THREE.SpriteMaterial({ map: draw(COLOURS[priority]), opacity, sizeAttenuation: false, depthTest: false, depthWrite: false, toneMapped: false, fog: false })
    this.#materials.set(key, material)
    return material
  }

  /** Shows where a note would hang. */
  preview(target: Target | null) {
    if (target) {
      if (!this.#preview) {
        this.#preview = new THREE.Sprite(this.#material('mittel', 0.7))
        this.#preview.renderOrder = 11
        this.#group.add(this.#preview)
      }
      this.#preview.position.copy(target.point)
      this.#preview.scale.setScalar(iconSize(this.#distance(target.point), this.#pixel()))
    } else {
      this.#preview?.removeFromParent()
      this.#preview = null
    }
  }

  /** Before each picture. Looks again only when something has moved. */
  frame() {
    this.#group.visible = this.visible && !document.body.classList.contains('bild')
    if (!this.#group.visible || !this.#icons.length) return
    this.#camera.updateMatrixWorld()
    const now = [...this.#camera.matrixWorld.elements, ...this.#camera.projectionMatrix.elements, this.#canvas.clientHeight].join(' ')
    if (now === this.#last) return
    this.#last = now
    const [aim, pixel] = [this.#aiming(), this.#pixel()]
    const seen = new THREE.Frustum().setFromProjectionMatrix(new THREE.Matrix4().multiplyMatrices(this.#camera.projectionMatrix, this.#camera.matrixWorldInverse))
    const around = new THREE.Sphere(undefined, 1)
    for (const { sprite } of this.#icons) {
      around.center.copy(sprite.position)
      sprite.visible = seen.intersectsSphere(around) && Boolean(aim?.sees(this.#camera.position, sprite.position))
      sprite.scale.setScalar(iconSize(this.#distance(sprite.position), pixel))
    }
  }

  /** The note whose icon is at a place in the window. */
  at(x: number, y: number): StoredPoint | null {
    if (!this.#group.visible) return null
    const { left, top, width, height } = this.#canvas.getBoundingClientRect()
    const pixel = this.#pixel()
    const hits = this.#icons.flatMap(({ point, sprite, shift }) => {
      if (!sprite.visible) return []
      const place = sprite.position.clone().project(this.#camera)
      if (place.z > 1) return []
      const size = sprite.scale.x / pixel
      const [dx, dy] = [x - left - ((place.x + 1) / 2) * width - shift * size, y - top - ((1 - place.y) / 2) * height]
      return Math.max(Math.abs(dx), Math.abs(dy)) <= size / 2 ? [{ point, distance: this.#distance(sprite.position) }] : []
    })
    return hits.sort((a, b) => a.distance - b.distance)[0]?.point ?? null
  }

  /** Where a note pinned at a place in the window would hang: on the surface there, or in the air at a distance. */
  target(x: number, y: number, air: number | null): Target | null {
    const aim = this.#aiming()
    if (!aim) return null
    const { left, top, width, height } = this.#canvas.getBoundingClientRect()
    this.#camera.updateMatrixWorld()
    const caster = new THREE.Raycaster()
    caster.setFromCamera(new THREE.Vector2(((x - left) / width) * 2 - 1, 1 - ((y - top) / height) * 2), this.#camera)
    const hit = aim.hit(caster.ray)
    if (air === null && !hit) return null
    const part = air === null ? hit!.part : null
    const point = air === null ? hit!.point : caster.ray.at(Math.min(air, Math.max(0, (hit?.distance ?? Infinity) - BEFORE)), new THREE.Vector3())
    return { part, point, ort: pinTo(this.#world!, part, [point.x, -point.z, point.y]) }
  }

  #aiming() {
    return (this.#aim ??= this.#world && this.#built && new Aim(this.#world, this.#built))
  }
  #distance(place: THREE.Vector3) {
    return Math.max(0.05, this.#camera.position.distanceTo(place))
  }
  /** Height of one pixel at a distance of 1. */
  #pixel() {
    return (2 * Math.tan((this.#camera.fov * Math.PI) / 360)) / this.#canvas.clientHeight
  }
}
