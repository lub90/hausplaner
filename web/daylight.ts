import * as THREE from 'three'
import { bounds, type Vec3 } from '../kern/plane.ts'
import type { Surroundings } from '../kern/schema.ts'
import type { SkyKind } from '../kern/sky.ts'
import type { SunPosition } from '../kern/sun.ts'
import type { World } from '../kern/walk.ts'
import { openLight, PANE, type LightMap, type Outside } from './bake.ts'
import type { FromWorker, ToWorker } from './bakeworker.ts'
import { chartsOf, groundUv, type Charts } from './charts.ts'
import { cornerCharts, Corners } from './corners.ts'
import { glowsOf, type Glow } from './glow.ts'
import { calculate, outsideOf, ROUNDS, type Job, type Light } from './rounds.ts'
import { lightLamps, soilOf, toView, type Built } from './scene.ts'

// Brings the calculated light into the picture. Illuminance is in klx throughout, so sun, sky and light map fit together.

/** Distance of the measuring points in the house, in metres. */
const TEXEL = 0.2
/** Exposure in rooms: the same for every room, sky and hour, so a dark room looks dark. */
const INSIDE = 3
/** The same at night with lamps on, when the eye is used to their weaker light. */
const EVENING = 20
/** With lamps on, rooms begin to change towards that below 5 klx on level ground outside. */
const DUSK = 15
/** Outside the eye adapts: this much light on level ground looks right there. */
const OUTSIDE = 6
/** Even light until the calculated one is there, in klx. */
const PREVIEW = 0.6

// three.js mixes fog into the finished picture. Its colour is the light of the sky here, so it has to come before exposure and
// tone mapping. It arrives in the colour space of the screen.
THREE.ShaderChunk.tonemapping_fragment = `#ifdef USE_FOG
  float fogFactor = smoothstep( fogNear, fogFar, vFogDepth );
  gl_FragColor.rgb = mix( gl_FragColor.rgb, sRGBTransferEOTF( vec4( fogColor, 1.0 ) ).rgb, fogFactor );
#endif
${THREE.ShaderChunk.tonemapping_fragment}`
THREE.ShaderChunk.fog_fragment = ''

const SHADOW_MAP = 4096
/** Distance of a surface to its own shadow in metres: two pixels of the shadow map, which covers `reach` to each side. */
export const shadowBias = (reach: number) => Math.max(0.03, (4 * reach) / SHADOW_MAP)

export type Progress = { kind: 'preview' | 'rounds' | 'done' | 'failed'; share: number; sun?: boolean; corners?: 'failed'; /** Only the light of the lamps failed. */ lamps?: true }

const onLevelGround = (sky: Outside['sky']) => sky.horizontal + (sky.sun ? sky.sun.illuminance * sky.sun.direction[2] : 0)

/** Exposure for the light that falls on level ground outside, and for lamps if they are on. */
export const exposureFor = ({ sky }: Pick<Outside, 'sky'>, outside: boolean, lamps = false): number => {
  const light = onLevelGround(sky)
  const rooms = lamps ? Math.min(EVENING, Math.max(INSIDE, DUSK / light)) : INSIDE
  return outside && light > 0 ? Math.min(rooms, OUTSIDE / light) : rooms
}

/** Moves exposure towards its goal like an eye does: by the same factor in the same time. */
export const adapt = (now: number, goal: number, seconds: number) => now * (goal / now) ** (1 - Math.exp(-seconds * 3))

type SkyColours = Pick<NonNullable<Surroundings['himmel']>, 'oben' | 'unten'>
const even = (name: string): Vec3 => {
  const { r, g, b } = new THREE.Color(name)
  const brightness = Math.max(1e-3, 0.2126 * r + 0.7152 * g + 0.0722 * b)
  return [r / brightness, g / brightness, b / brightness]
}

/** Colour of the sky at a height (sine), with a brightness of 1. The project may name its colours for a clear sky;
 *  how bright it is always comes from the calculation. */
export function skyTint({ sky, skyColour }: Outside, colours: SkyColours | null | undefined): (up: number) => Vec3 {
  if (!colours || sky.kind !== 'sonnig') return () => skyColour
  const [high, low] = [even(colours.oben), even(colours.unten)]
  return (up) => low.map((c, i) => c + (high[i]! - c) * Math.min(1, Math.max(0, up) * 1.6)) as Vec3
}

/** Average colour and brightness just above the horizon: distant ground fades into it. */
export function hazeOf(outside: Outside, colours?: SkyColours | null): Vec3 {
  const up = Math.sin((3 * Math.PI) / 180)
  const flat = Math.sqrt(1 - up * up)
  const ways = Array.from({ length: 16 }, (_, i) => (i * Math.PI) / 8)
  const light = ways.reduce((sum, a) => sum + outside.sky.luminance([Math.sin(a) * flat, Math.cos(a) * flat, up]), 0) / ways.length
  return skyTint(outside, colours)(up).map((c) => c * light) as Vec3
}

/** Photos of the distance are shown as they are by day and get darker below this much light on level ground, in klx. */
const PHOTO = 10
export const photoBrightness = ({ sky }: Pick<Outside, 'sky'>) => Math.min(1, onLevelGround(sky) / PHOTO)

/** The sky all around as a picture; below the horizon the ground far away. */
export function skyPicture(outside: Outside, width = 256, colours?: SkyColours | null): { data: Uint16Array<ArrayBuffer>; width: number; height: number } {
  const { sky, skyColour, sunColour, ground } = outside
  const tint = skyTint(outside, colours)
  const height = width / 2
  const data = new Uint16Array(width * height * 4)
  const sun = sky.sun ? sky.sun.illuminance * sky.sun.direction[2] : 0
  const half = (v: number) => THREE.DataUtils.toHalfFloat(Math.min(65000, v))
  for (let row = 0; row < height; row++) {
    // As three.js reads it: from below upwards, and around from the west over the north.
    const up = ((row + 0.5) / height - 0.5) * Math.PI
    const above = up > 0 ? tint(Math.sin(up)) : null
    for (let column = 0; column < width; column++) {
      const around = ((column + 0.5) / width - 0.5) * 2 * Math.PI
      const light = up > 0 ? sky.luminance([Math.cos(up) * Math.cos(around), -Math.cos(up) * Math.sin(around), Math.sin(up)]) : 0
      const colour = skyColour.map((c, i) => (above ? light * above[i]! : (ground / Math.PI) * (sky.horizontal * c + sun * sunColour[i]!)))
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
export function mapPicture({ charts, openAt, width, height }: Charts, light: Float32Array, open: Vec3 = [0, 0, 0]): Uint16Array<ArrayBuffer> {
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
  for (let row = -1; row < 3; row++) {
    for (let column = -1; column < 3; column++) data.set([...open, 1].map((v) => THREE.DataUtils.toHalfFloat(v)), ((openAt.y + row) * width + openAt.x + column) * 4)
  }
  return data
}

/** Workers for one calculation; `stop` ends them at once. */
function team(charts: Charts, light: Light, onError: (error: Error) => void) {
  const waiting = new Map<number, { resolve: (result: Float32Array | Uint8Array) => void; reject: (error: Error) => void }>()
  let [last, next] = [0, 0]
  const workers = Array.from({ length: Math.max(1, Math.min(8, (navigator.hardwareConcurrency || 4) - 2)) }, () => {
    const worker = new Worker(new URL('./bakeworker.ts', import.meta.url), { type: 'module' })
    worker.onmessage = ({ data }: MessageEvent<FromWorker>) => {
      const job = waiting.get(data.id)
      if ('error' in data) job?.reject(new Error(data.error))
      else job?.resolve(data.result)
      waiting.delete(data.id)
    }
    worker.onerror = (event) => onError(new Error(event.message || 'worker'))
    worker.postMessage({ charts, light } satisfies ToWorker)
    return worker
  })
  return {
    size: workers.length,
    run: (job: Job) =>
      new Promise<Float32Array | Uint8Array>((resolve, reject) => {
        const id = last++
        waiting.set(id, { resolve, reject })
        workers[next++ % workers.length]!.postMessage({ id, job } satisfies ToWorker)
      }),
    stop: () => workers.forEach((w) => w.terminate()),
  }
}

function useCorners(group: THREE.Object3D, map: THREE.Texture | null) {
  group.traverse((part) => {
    if (!(part instanceof THREE.Mesh)) return
    for (const material of [part.material].flat()) {
      if (!(material instanceof THREE.MeshStandardMaterial) || material.aoMap === map) continue
      material.aoMap = map
      material.needsUpdate = true
    }
  })
}

/** Light from one kind of source. `map` is null until the first round, and may be rough while it is `open`. */
interface Part {
  map: Float32Array | null
  state: 'open' | 'done' | 'failed'
}
const open = (): Part => ({ map: null, state: 'open' })

/** Shows daylight and the light of lamps. Both are calculated for themselves and add up in the picture. */
export class Daylight {
  readonly #view: THREE.WebGLRenderer
  readonly #scene: THREE.Scene
  readonly #onProgress: (progress: Progress) => void
  /** Two suns: the share that glass holds back has shadows of glass as well. */
  readonly #suns = [PANE, 1 - PANE].map((share) => ({ share, light: new THREE.DirectionalLight(0xffffff, 0) }))
  #team: ReturnType<typeof team> | null = null
  /** What the team works on. */
  #working: 'day' | 'lamps' | null = null
  /** How many of the two are finished since the last time all was. */
  #finished = 0
  #light: Light | null = null
  #outside: Outside | null = null
  #map: THREE.DataTexture | null = null
  #built: Built | null = null
  /** These stay while only date, time or sky change. */
  #charts: Charts | null = null
  #glows: Glow[] = []
  readonly #parts = { day: open(), lamps: open() }
  #on = true
  /** Corner shadows of the house shown; they stay while only the light changes. */
  #corners: Corners | null = null
  #cornerMap: THREE.DataTexture | null = null
  #cornersFailed = false

  constructor(view: THREE.WebGLRenderer, scene: THREE.Scene, onProgress: (progress: Progress) => void) {
    this.#view = view
    this.#scene = scene
    this.#onProgress = onProgress
    for (const { light } of this.#suns) {
      light.castShadow = true
      light.shadow.mapSize.set(SHADOW_MAP, SHADOW_MAP)
      light.shadow.autoUpdate = false
      scene.add(light, light.target)
    }
  }

  /** Lights a newly built scene. Sun and shapes show at once, the rest of the light follows. */
  show(world: World, built: Built, kind: SkyKind, position: SunPosition | null) {
    this.#stop()
    const soil = soilOf(world, built.surroundings)
    if (this.#built !== built) {
      // Houses share some materials, which may still carry the shadows of the one before.
      useCorners(built.group, null)
      this.#cornerMap?.dispose()
      this.#corners = this.#cornerMap = null
      this.#built = built
      built.group.updateMatrixWorld(true)
      this.#charts = chartsOf(built.group, TEXEL, soil)
      for (const ground of built.grounds) groundUv(this.#charts, ground.geometry)
      this.#glows = glowsOf(built.group)
      this.#parts.lamps = open()
    }
    const [r, g, b] = soil.albedo
    this.#light = { kind, position, ground: 0.2126 * r + 0.7152 * g + 0.0722 * b, pits: world.pits }
    this.#outside = outsideOf(this.#light)
    this.#parts.day = open()
    if (this.#parts.lamps.state === 'failed') this.#parts.lamps = open()
    this.#cornersFailed = false
    this.#finished = 0

    const colours = built.surroundings?.himmel
    this.#setSky(this.#outside, colours)
    built.distance?.userData.brightness.setScalar(photoBrightness(this.#outside))
    this.#setSun(world, built.group, this.#outside)
    lightLamps(built.group, this.#on)
    this.#paint()
    this.#work()
  }

  /** Switches all lamps on or off. What is calculated already shows at once. */
  switchLamps(on: boolean) {
    if (on === this.#on) return
    this.#on = on
    if (!this.#built) return
    lightLamps(this.#built.group, on)
    if (!on && this.#working === 'lamps') this.#stop()
    this.#paint()
    this.#work()
  }

  get #dark() {
    return this.#outside!.sky.horizontal === 0
  }

  #stop() {
    this.#team?.stop()
    this.#team = this.#working = null
  }

  /** What is still to be calculated, in this order. Without daylight, lamps would show in a preview that is wrong by far. */
  #left(): ('day' | 'lamps')[] {
    const { day, lamps } = this.#parts
    if (day.state === 'failed') return []
    return [...(!this.#dark && day.state === 'open' ? (['day'] as const) : []), ...(this.#on && this.#glows.length && lamps.state === 'open' ? (['lamps'] as const) : [])]
  }

  /** Calculates what is left, one after the other; work that runs goes on. */
  #work() {
    if (this.#team) return
    const left = this.#left()
    const [next] = left
    const corners = this.#cornersFailed ? ({ corners: 'failed' } as const) : {}
    if (!next) {
      this.#finished = 0
      if (this.#parts.day.state === 'failed') return this.#onProgress({ kind: 'failed', share: 0 })
      if (this.#on && this.#parts.lamps.state === 'failed') return this.#onProgress({ kind: 'failed', share: 0, lamps: true, ...corners })
      return this.#onProgress({ kind: 'done', share: 1, ...corners })
    }
    const tell = (share: number) => {
      const all = (this.#finished + share) / (this.#finished + this.#left().length)
      // The end is told once everything is there.
      if (all < 1) this.#onProgress({ kind: all ? 'rounds' : 'preview', share: all, ...(!all && { sun: this.#outside!.sky.sun !== null }), ...(this.#cornersFailed && { corners: 'failed' }) })
    }
    tell(0)
    const [charts, part] = [this.#charts!, this.#parts[next]]
    // Lamps are calculated as at night.
    const light: Light = next === 'day' ? this.#light! : { ...this.#light!, position: { altitude: -90, azimuth: 0 }, lamps: this.#glows }
    const end = (state: 'done' | 'failed') => {
      if (this.#team !== own) return
      this.#stop()
      part.state = state
      if (state === 'failed') part.map = null
      else this.#finished++
      if (state === 'failed') this.#paint()
      this.#work()
    }
    const fail = (error: unknown) => {
      if (this.#team === own) console.error(error)
      end('failed')
    }
    const own = team(charts, light, fail)
    this.#team = own
    this.#working = next
    const afterFirst = async () => {
      if (this.#cornerMap || this.#cornersFailed) return
      try {
        this.#corners ??= new Corners(cornerCharts(this.#built!.group))
        if (await this.#corners.finish(own.run, own.size * 2, () => this.#team !== own) && this.#team === own) this.#setCorners(this.#corners)
      } catch (error) {
        // The light does without them.
        console.error(error)
        if (this.#team === own) this.#cornersFailed = true
      }
    }
    const onRound = ({ diffuse }: LightMap, share: number) => {
      part.map = diffuse
      this.#paint()
      tell(share)
    }
    calculate(charts, light, own.run, { parts: own.size * 4, rounds: ROUNDS, onRound, afterFirst, stopped: () => this.#team !== own })
      .then(() => end('done'))
      .catch(fail)
  }

  /** Shows the sum of what is calculated so far, and an even light where nothing is yet. */
  #paint() {
    const [charts, dark] = [this.#charts!, this.#dark]
    const lit = this.#on && this.#glows.length > 0
    const day = this.#parts.day.map
    const lamps = lit ? this.#parts.lamps.map : null
    const even = !day && !dark ? PREVIEW : dark && lit && !lamps && this.#parts.lamps.state === 'open' ? (PREVIEW * INSIDE) / EVENING : 0
    if (!day && !lamps) return this.#setMap(picture(new Uint16Array([even, even, even, 1].map((v) => THREE.DataUtils.toHalfFloat(v))), 1, 1))
    const sum = day && lamps ? day.map((v, i) => v + lamps[i]!) : (day ?? lamps!.map((v) => v + even))
    // Things in the open get no lamplight.
    const free: Vec3 = day ? openLight(this.#outside!) : [even, even, even]
    this.#setMap(picture(mapPicture(charts, sum, free), charts.width, charts.height))
  }

  /** Lets the eye get used to the light where the viewer stands. */
  look(outside: boolean, seconds: number) {
    if (this.#outside) this.#view.toneMappingExposure = adapt(this.#view.toneMappingExposure, exposureFor(this.#outside, outside, this.#on && this.#glows.length > 0), seconds)
  }

  /** Shadows are drawn once; an image with transparent places changes them afterwards. */
  renewShadows() {
    for (const { light } of this.#suns) light.shadow.needsUpdate = light.visible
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

  /** Darkens the light of sky and surfaces in corners; three.js leaves direct sun alone. */
  #setCorners(corners: Corners) {
    const { openAt, width, height } = corners.charts
    const map = new THREE.DataTexture(corners.picture(), width, height, THREE.RedFormat, THREE.UnsignedByteType)
    map.minFilter = map.magFilter = THREE.LinearFilter
    map.channel = 2
    map.needsUpdate = true
    this.#built!.group.traverse((part) => {
      if (!(part instanceof THREE.Mesh)) return
      // Ground and marks have no shadows of their own, but may share a material with the house.
      const { geometry } = part as THREE.Mesh
      if (!geometry.getAttribute('uv2')) {
        const free = [(openAt.x + 1) / width, (openAt.y + 1) / height]
        geometry.setAttribute('uv2', new THREE.BufferAttribute(new Float32Array(geometry.getAttribute('position').count * 2).map((_, i) => free[i % 2]!), 2))
      }
    })
    useCorners(this.#built!.group, map)
    this.#cornerMap = map
  }

  #setSky(outside: Outside, colours: SkyColours | null | undefined) {
    const { data, width, height } = skyPicture(outside, 256, colours)
    const sky = picture(data, width, height)
    sky.mapping = THREE.EquirectangularReflectionMapping
    if (this.#scene.background instanceof THREE.Texture) this.#scene.background.dispose()
    this.#scene.background = sky
    // Distant ground fades into the sky.
    this.#scene.fog = new THREE.Fog(new THREE.Color(...hazeOf(outside, colours)), 80, 300)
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
      light.shadow.normalBias = shadowBias(reach)
      light.shadow.needsUpdate = true
    }
  }
}
