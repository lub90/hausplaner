import * as THREE from 'three'
import { bounds } from '../kern/plane.ts'
import type { SkyKind } from '../kern/sky.ts'
import type { SunPosition } from '../kern/sun.ts'
import type { World } from '../kern/walk.ts'
import { PANE, type LightMap, type Outside } from './bake.ts'
import type { FromWorker, ToWorker } from './bakeworker.ts'
import { chartsOf, groundUv, type Charts } from './charts.ts'
import { calculate, outsideOf, ROUNDS, type Job, type Light } from './rounds.ts'
import { soilOf, toView, type Built } from './scene.ts'

// Brings the calculated light into the picture. Illuminance is in klx throughout, so sun, sky and light map fit together.

/** Distance of the measuring points in the house, in metres. */
const TEXEL = 0.2
/** Exposure in rooms: the same for every room, sky and hour, so a dark room looks dark. */
const INSIDE = 3
/** Outside the eye adapts: this much light on level ground looks right there. */
const OUTSIDE = 6
/** Even light until the calculated one is there, in klx. */
const PREVIEW = 0.6

export type Progress = { kind: 'preview' | 'rounds' | 'done' | 'failed'; share: number }

/** Exposure for the light that falls on level ground outside. */
export const exposureFor = ({ sky }: Pick<Outside, 'sky'>, outside: boolean): number => {
  const light = sky.horizontal + (sky.sun ? sky.sun.illuminance * sky.sun.direction[2] : 0)
  return outside && light > 0 ? Math.min(INSIDE, OUTSIDE / light) : INSIDE
}

/** Moves exposure towards its goal like an eye does: by the same factor in the same time. */
export const adapt = (now: number, goal: number, seconds: number) => now * (goal / now) ** (1 - Math.exp(-seconds * 3))

/** The sky all around as a picture; below the horizon the ground far away. */
export function skyPicture({ sky, skyColour, sunColour, ground }: Outside, width = 256): { data: Uint16Array<ArrayBuffer>; width: number; height: number } {
  const height = width / 2
  const data = new Uint16Array(width * height * 4)
  const sun = sky.sun ? sky.sun.illuminance * sky.sun.direction[2] : 0
  const half = (v: number) => THREE.DataUtils.toHalfFloat(Math.min(65000, v))
  for (let row = 0; row < height; row++) {
    // As three.js reads it: from below upwards, and around from the west over the north.
    const up = ((row + 0.5) / height - 0.5) * Math.PI
    for (let column = 0; column < width; column++) {
      const around = ((column + 0.5) / width - 0.5) * 2 * Math.PI
      const light = up > 0 ? sky.luminance([Math.cos(up) * Math.cos(around), -Math.cos(up) * Math.sin(around), Math.sin(up)]) : 0
      const colour = skyColour.map((c, i) => (up > 0 ? light * c : (ground / Math.PI) * (sky.horizontal * c + sun * sunColour[i]!)))
      data.set([...colour.map(half), half(1)], (row * width + column) * 4)
    }
  }
  return { data, width, height }
}

const picture = (data: Uint16Array<ArrayBuffer>, width: number, height: number) => {
  const texture = new THREE.DataTexture(data, width, height, THREE.RGBAFormat, THREE.HalfFloatType)
  texture.minFilter = texture.magFilter = THREE.LinearFilter
  texture.needsUpdate = true
  return texture
}

const clamp = (i: number, count: number) => Math.min(count - 1, Math.max(0, i))

/** The light map as a picture: every surface has its own rectangle. The rim repeats its edge, so that no light of a neighbour mixes in. */
export function mapPicture({ charts, width, height }: Charts, light: Float32Array): Uint16Array<ArrayBuffer> {
  const data = new Uint16Array(width * height * 4)
  for (const { first, columns, rows, x, y } of charts) {
    for (let row = -1; row <= rows; row++) {
      for (let column = -1; column <= columns; column++) {
        const from = (first + clamp(row, rows) * columns + clamp(column, columns)) * 3
        const to = ((y + row) * width + x + column) * 4
        for (let i = 0; i < 3; i++) data[to + i] = THREE.DataUtils.toHalfFloat(Math.min(65000, light[from + i]!))
        data[to + 3] = THREE.DataUtils.toHalfFloat(1)
      }
    }
  }
  return data
}

/** Workers for one calculation; `stop` ends them at once. */
function team(charts: Charts, light: Light, onError: (error: Error) => void) {
  const waiting = new Map<number, (result: Float32Array | Uint8Array) => void>()
  let [last, next] = [0, 0]
  const workers = Array.from({ length: Math.max(1, Math.min(8, (navigator.hardwareConcurrency || 4) - 2)) }, () => {
    const worker = new Worker(new URL('./bakeworker.ts', import.meta.url), { type: 'module' })
    worker.onmessage = ({ data }: MessageEvent<FromWorker>) => {
      waiting.get(data.id)?.(data.result)
      waiting.delete(data.id)
    }
    worker.onerror = (event) => onError(new Error(event.message || 'worker'))
    worker.postMessage({ charts, light } satisfies ToWorker)
    return worker
  })
  return {
    size: workers.length,
    run: (job: Job) =>
      new Promise<Float32Array | Uint8Array>((resolve) => {
        const id = last++
        waiting.set(id, resolve)
        workers[next++ % workers.length]!.postMessage({ id, job } satisfies ToWorker)
      }),
    stop: () => workers.forEach((w) => w.terminate()),
  }
}

export class Daylight {
  readonly #view: THREE.WebGLRenderer
  readonly #scene: THREE.Scene
  readonly #onProgress: (progress: Progress) => void
  /** Two suns: the share that glass holds back has shadows of glass as well. */
  readonly #suns = [PANE, 1 - PANE].map((share) => ({ share, light: new THREE.DirectionalLight(0xffffff, 0) }))
  #team: ReturnType<typeof team> | null = null
  #outside: Outside | null = null
  #map: THREE.DataTexture | null = null
  #built: Built | null = null

  constructor(view: THREE.WebGLRenderer, scene: THREE.Scene, onProgress: (progress: Progress) => void) {
    this.#view = view
    this.#scene = scene
    this.#onProgress = onProgress
    for (const { light } of this.#suns) {
      light.castShadow = true
      light.shadow.mapSize.set(4096, 4096)
      light.shadow.normalBias = 0.03
      light.shadow.autoUpdate = false
      scene.add(light, light.target)
    }
  }

  /** Lights a newly built scene. Sun and shapes show at once, the rest of the light follows. */
  show(world: World, built: Built, kind: SkyKind, position: SunPosition | null) {
    this.#team?.stop()
    this.#team = null
    this.#built = built
    const soil = soilOf(world)
    const [r, g, b] = soil.albedo
    const light: Light = { kind, position, ground: 0.2126 * r + 0.7152 * g + 0.0722 * b, pits: world.pits }
    this.#outside = outsideOf(light)
    built.group.updateMatrixWorld(true)
    const charts = chartsOf(built.group, TEXEL, soil)
    groundUv(charts, built.ground.geometry)

    const dark = this.#outside.sky.horizontal === 0
    this.#setMap(picture(new Uint16Array([PREVIEW, PREVIEW, PREVIEW, 1].map((v, i) => THREE.DataUtils.toHalfFloat(dark && i < 3 ? 0 : v))), 1, 1))
    this.#setSky(this.#outside)
    this.#setSun(world, built.group, this.#outside)
    if (dark) return this.#onProgress({ kind: 'done', share: 1 })

    this.#onProgress({ kind: 'preview', share: 0 })
    const fail = (error: unknown) => {
      if (this.#team !== own) return
      console.error(error)
      own.stop()
      this.#team = null
      this.#onProgress({ kind: 'failed', share: 0 })
    }
    const own = team(charts, light, fail)
    this.#team = own
    const onRound = ({ diffuse }: LightMap, share: number) => {
      this.#setMap(picture(mapPicture(charts, diffuse), charts.width, charts.height))
      this.#onProgress({ kind: share < 1 ? 'rounds' : 'done', share })
    }
    calculate(charts, light, own.run, { parts: own.size * 4, rounds: ROUNDS, onRound, stopped: () => this.#team !== own })
      .then(() => {
        if (this.#team !== own) return
        own.stop()
        this.#team = null
      })
      .catch(fail)
  }

  /** Lets the eye get used to the light where the viewer stands. */
  look(outside: boolean, seconds: number) {
    if (this.#outside) this.#view.toneMappingExposure = adapt(this.#view.toneMappingExposure, exposureFor(this.#outside, outside), seconds)
  }

  /** Draws the shadows, with and without glass, if they have changed. */
  shadows(camera: THREE.Camera) {
    const [through, held] = this.#suns
    if (!this.#built || !through!.light.shadow.needsUpdate) return
    const glass = this.#built.glass
    for (const { light } of [through!, held!]) {
      for (const pane of glass) pane.castShadow = light === held!.light
      for (const other of this.#suns) other.light.shadow.needsUpdate = other.light === light
      this.#view.render(this.#scene, camera)
    }
  }

  #setMap(map: THREE.DataTexture) {
    map.channel = 1
    this.#built!.group.traverse((part) => {
      if (!(part instanceof THREE.Mesh)) return
      for (const material of [part.material].flat()) {
        if (!(material instanceof THREE.MeshStandardMaterial)) continue
        if (!material.lightMap) material.needsUpdate = true
        material.lightMap = map
      }
    })
    this.#map?.dispose()
    this.#map = map
  }

  #setSky(outside: Outside) {
    const { data, width, height } = skyPicture(outside)
    const sky = picture(data, width, height)
    sky.mapping = THREE.EquirectangularReflectionMapping
    if (this.#scene.background instanceof THREE.Texture) this.#scene.background.dispose()
    this.#scene.background = sky
  }

  #setSun(world: World, group: THREE.Group, { sky, sunColour }: Outside) {
    const { sun } = sky
    // Everything on the way to the sun may cast shadows; only the plot and the house receive them, so that they are sharp there.
    const near = bounds([...world.plot.grundstueck.grenze, ...world.pits.flatMap((p) => p.outline)])
    const middle: [number, number] = [(near.minX + near.maxX) / 2, (near.minY + near.maxY) / 2]
    const target = toView([...middle, world.terrain(middle)])
    const reach = Math.hypot(near.maxX - near.minX, near.maxY - near.minY) / 2 + 10
    const all = new THREE.Sphere()
    new THREE.Box3().setFromObject(group).getBoundingSphere(all)
    const far = all.radius + all.center.distanceTo(target) + 1
    for (const { share, light } of this.#suns) {
      light.visible = sun !== null
      if (!sun) continue
      light.color.setRGB(...sunColour)
      light.intensity = sun.illuminance * share
      light.target.position.copy(target)
      light.position.copy(target).addScaledVector(toView(sun.direction), far)
      Object.assign(light.shadow.camera, { left: -reach, right: reach, top: reach, bottom: -reach, near: 0.5, far: 2 * far })
      light.shadow.camera.updateProjectionMatrix()
      light.shadow.needsUpdate = true
    }
  }
}
