import * as THREE from 'three'
import { Line2 } from 'three/addons/lines/Line2.js'
import { LineGeometry } from 'three/addons/lines/LineGeometry.js'
import { LineMaterial } from 'three/addons/lines/LineMaterial.js'
import { span } from '../kern/measuring.ts'
import type { Vec3 } from '../kern/plane.ts'
import { label } from './scene.ts'
import { Surfaces, type Found } from './surfaces.ts'
import { texts } from './texts.ts'

// Measuring with the pointer while walking. What is measured lives only in the page.

/** How near a corner or edge attracts the pointer, in pixels. */
const REACH = 12
/** Height of the text of a measurement and size of the marks at its ends, in pixels. */
const [TEXT, END, POINTER] = [26, 9, 13]
/** Two clicks closer together than this are the same place. */
const SAME = 0.001

/** Tangent of the angle that `pixels` cover in the middle of a window of this height. */
export const reachOf = (verticalAngle: number, height: number, pixels: number) => (2 * Math.tan((verticalAngle * Math.PI) / 360) * pixels) / height

type Key = Pick<KeyboardEvent, 'key' | 'ctrlKey' | 'metaKey' | 'altKey' | 'repeat'> & { target: unknown }

/** What a key does. Typing in a field never measures. */
export function keyFor(event: Key, active: boolean): 'toggle' | 'cancel' | 'last' | null {
  if (event.ctrlKey || event.metaKey || event.altKey || event.repeat) return null
  const target = event.target as Partial<Element> | null
  if (target?.closest?.('input, select, textarea')) return null
  if (event.key.toLowerCase() === 'm') return 'toggle'
  if (!active) return null
  return event.key === 'Escape' ? 'cancel' : event.key === 'Delete' ? 'last' : null
}

export interface Measurement {
  from: THREE.Vector3
  to: THREE.Vector3
}

/** The clicks: every second one ends a measurement. */
export class Measurements {
  start: Found | null = null
  done: Measurement[] = []

  set(place: Found) {
    if (!this.start) this.start = place
    else if (this.start.point.distanceTo(place.point) >= SAME) {
      this.done.push({ from: this.start.point, to: place.point })
      this.start = null
    }
  }
  cancel() {
    this.start = null
  }
  removeLast() {
    this.done.pop()
  }
  clear() {
    this.start = null
    this.done = []
  }
}

const COLOURS = { free: 0xffffff, edge: 0xffd54a, corner: 0xff9d2e, square: 0x6fe08a }
const LINE = 0xffd54a

const toModel = ({ x, y, z }: THREE.Vector3): Vec3 => [x, -z, y]

function dotMark(colour: number) {
  const canvas = document.createElement('canvas')
  canvas.width = canvas.height = 32
  const context = canvas.getContext('2d')!
  context.beginPath()
  context.arc(16, 16, 12, 0, 2 * Math.PI)
  context.fillStyle = '#ffffff'
  context.fill()
  context.lineWidth = 5
  context.strokeStyle = '#14181c'
  context.stroke()
  return onTop(new THREE.Sprite(new THREE.SpriteMaterial({ map: new THREE.CanvasTexture(canvas), color: colour, toneMapped: false, fog: false })))
}

/** Same size on screen at any distance; hidden as a whole or not at all. */
function onTop(sprite: THREE.Sprite) {
  Object.assign(sprite.material, { sizeAttenuation: false, depthTest: false, depthWrite: false })
  sprite.renderOrder = 10
  return sprite
}

/** A line with its ends and its length. */
class Drawn {
  readonly group = new THREE.Group()
  readonly #line: Line2
  readonly #ends = [dotMark(COLOURS.free), dotMark(COLOURS.free)]
  readonly #middle: THREE.Vector3
  readonly #text: THREE.Sprite

  constructor({ from, to }: Measurement, colour: number) {
    const geometry = new LineGeometry().setPositions([...from.toArray(), ...to.toArray()])
    // In front of the surface it lies on.
    const material = new LineMaterial({ color: colour, linewidth: 3, toneMapped: false, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -40 })
    this.#line = new Line2(geometry, material)
    this.#middle = from.clone().lerp(to, 0.5)
    this.#text = onTop(label(texts.measured(span(toModel(from), toModel(to)))))
    this.#text.renderOrder = 11
    this.#text.position.copy(this.#middle)
    this.#ends[0]!.position.copy(from)
    this.#ends[1]!.position.copy(to)
    this.group.add(this.#line, ...this.#ends, this.#text)
  }

  /** `pixel` is the height of one pixel at a distance of 1. */
  show(sees: (place: THREE.Vector3) => boolean, pixel: number) {
    for (const [sprite, size] of [[this.#text, TEXT], [this.#ends[0]!, END], [this.#ends[1]!, END]] as const) {
      sprite.scale.set((sprite.scale.x / sprite.scale.y) * size * pixel, size * pixel, 1)
      sprite.visible = sees(sprite.position)
    }
  }

  dispose() {
    this.group.removeFromParent()
    this.#line.geometry.dispose()
    this.#line.material.dispose()
    for (const { material } of [...this.#ends, this.#text]) {
      material.map?.dispose()
      material.dispose()
    }
  }
}

/** The measuring tool: finds the place under the pointer and draws what is measured. */
export class MeasureTool {
  readonly #canvas: HTMLCanvasElement
  readonly #camera: THREE.PerspectiveCamera
  readonly #group = new THREE.Group()
  readonly #points = new Measurements()
  readonly #drawn = new Map<Measurement, Drawn>()
  readonly #onChange: () => void
  #built: { group: THREE.Group; glass: THREE.Mesh[] } | null = null
  /** Made on first use: most of the time nobody measures. */
  #surfaces: Surfaces | null = null
  #pointer: [number, number] | null = null
  #running: Drawn | null = null
  #mark: { sprite: THREE.Sprite; kind: Found['kind'] } | null = null
  #last = ''
  #active = false

  constructor(canvas: HTMLCanvasElement, scene: THREE.Scene, camera: THREE.PerspectiveCamera, onChange: () => void) {
    this.#canvas = canvas
    this.#camera = camera
    this.#onChange = onChange
    scene.add(this.#group)
    canvas.addEventListener('pointermove', (event) => (this.#pointer = [event.clientX, event.clientY]))
    canvas.addEventListener('pointerleave', () => (this.#pointer = null))
  }

  get active() {
    return this.#active
  }
  get count() {
    return this.#points.done.length
  }

  /** What was measured stays when measuring is switched off. */
  switch(on: boolean) {
    this.#active = on
    this.#change(() => this.#points.cancel())
  }
  /** Another scene: the old numbers no longer belong to it. */
  use(built: { group: THREE.Group; glass: THREE.Mesh[] }) {
    this.#built = built
    this.#surfaces = null
    this.#change(() => this.#points.clear())
  }
  tap(x: number, y: number) {
    this.#pointer = [x, y]
    const place = this.#active && this.#find()
    if (place) this.#change(() => this.#points.set(place))
  }
  cancel() {
    this.#change(() => this.#points.cancel())
  }
  removeLast() {
    this.#change(() => this.#points.removeLast())
  }
  clear() {
    this.#change(() => this.#points.clear())
  }

  /** Before each picture. Looks again only when something has moved. */
  frame() {
    if (!this.#active && !this.count) return
    this.#camera.updateMatrixWorld()
    const { clientWidth, clientHeight } = this.#canvas
    const now = [...this.#camera.matrixWorld.elements, ...this.#camera.projectionMatrix.elements, clientWidth, clientHeight, ...(this.#pointer ?? [])].join(' ')
    if (now === this.#last) return
    this.#last = now
    const surfaces = this.#found()
    if (!surfaces) return
    const pixel = reachOf(this.#camera.fov, clientHeight, 1)
    const eye = this.#camera.position
    const sees = (place: THREE.Vector3) => surfaces.sees(eye, place)
    for (const drawn of this.#drawn.values()) drawn.show(sees, pixel)
    this.#follow(this.#active ? this.#find() : null, pixel)
  }

  /** The mark under the pointer and the line that follows it. */
  #follow(place: Found | null, pixel: number) {
    this.#running?.dispose()
    this.#running = null
    const { start } = this.#points
    // Without a place under the pointer, the start alone stays visible.
    const marked = place ?? start
    if (this.#mark && this.#mark.kind !== marked?.kind) this.#dropMark()
    if (start && place && start.point.distanceTo(place.point) >= SAME) {
      this.#running = new Drawn({ from: start.point, to: place.point }, place.kind === 'square' ? COLOURS.square : LINE)
      this.#running.show(() => true, pixel)
      this.#group.add(this.#running.group)
    }
    if (!marked) return
    if (!this.#mark) {
      this.#mark = { sprite: dotMark(COLOURS[marked.kind]), kind: marked.kind }
      this.#mark.sprite.renderOrder = 12
      this.#group.add(this.#mark.sprite)
    }
    this.#mark.sprite.position.copy(marked.point)
    this.#mark.sprite.scale.setScalar(POINTER * pixel)
  }

  #dropMark() {
    const { sprite } = this.#mark!
    sprite.removeFromParent()
    sprite.material.map?.dispose()
    sprite.material.dispose()
    this.#mark = null
  }

  #found() {
    return (this.#surfaces ??= this.#built && new Surfaces(this.#built.group, this.#built.glass))
  }

  #find(): Found | null {
    if (!this.#pointer) return null
    const { left, top, width, height } = this.#canvas.getBoundingClientRect()
    const [x, y] = this.#pointer
    const caster = new THREE.Raycaster()
    const ray = (dx: number, dy: number) => {
      caster.setFromCamera(new THREE.Vector2(((x + dx - left) / width) * 2 - 1, 1 - ((y + dy - top) / height) * 2), this.#camera)
      return caster.ray.clone()
    }
    this.#camera.updateMatrixWorld()
    const around = Array.from({ length: 8 }, (_, i) => ray(REACH * Math.cos((i * Math.PI) / 4), REACH * Math.sin((i * Math.PI) / 4)))
    return this.#found()?.find([ray(0, 0), ...around], this.#points.start, reachOf(this.#camera.fov, height, REACH)) ?? null
  }

  #change(change: () => void) {
    change()
    const { done } = this.#points
    for (const [measurement, drawn] of this.#drawn) {
      if (done.includes(measurement)) continue
      drawn.dispose()
      this.#drawn.delete(measurement)
    }
    for (const measurement of done) {
      if (this.#drawn.has(measurement)) continue
      const drawn = new Drawn(measurement, LINE)
      this.#drawn.set(measurement, drawn)
      this.#group.add(drawn.group)
    }
    this.#follow(null, 1)
    this.#last = ''
    this.#onChange()
  }
}
