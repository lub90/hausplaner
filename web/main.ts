import * as THREE from 'three'
import { placeName } from '../kern/place.ts'
import { bounds } from '../kern/plane.ts'
import { createWorld, startPose, type Pose, type Position, type World } from '../kern/walk.ts'
import type { Location } from '../kern/notes.ts'
import { placeHere, visit } from '../kern/visit.ts'
import type { Plot } from '../kern/schema.ts'
import type { AppState } from '../server/load.ts'
import { comparePanel } from './compare.ts'
import { Controls, stride } from './controls.ts'
import { button, byId } from './dom.ts'
import { Looks, TextureStore } from './looks.ts'
import { Panels } from './panels.ts'
import { pointsPanel, talksPanel } from './points.ts'
import { areasPanel } from './areas.ts'
import { floorsPanel } from './floors.ts'
import { plansPanel } from './plans.ts'
import { rulesPanel } from './rules.ts'
import { buildScene, disposeScene, toView, type Drawing } from './scene.ts'
import { statesPanel, type ViewedState } from './states.ts'
import { texts } from './texts.ts'

const EYES = 1.65

const canvas = byId<HTMLCanvasElement>('view')
const variantList = byId<HTMLSelectElement>('variant')
const entrance = byId<HTMLButtonElement>('entrance')

byId('variant-label').textContent = texts.variant
byId('help').textContent = texts.help
byId('place').textContent = texts.loading
entrance.textContent = texts.entrance

let state: AppState | null = null
let connected = true
let drawingError: string | null = null
let chosen: string | null = null
/** An old state shown instead of the current one. */
let viewed: ViewedState | null = null
let world: World | null = null
let shown: Drawing | null = null
const textures = new TextureStore()
let at: Position | null = null
/** Where the viewer last went on their own. Another house may lack that floor for a while. */
let stood: Position | null = null
/** Height of the eyes; follows the feet smoothly on steps. */
let eyes = 0

const renderer = createRenderer()
const scene = new THREE.Scene()
const camera = new THREE.PerspectiveCamera(70, 1, 0.05, 600)
camera.rotation.order = 'YXZ'
const sun = new THREE.DirectionalLight(0xfff3df, 2.6)
const controls = new Controls(canvas)

function createRenderer(): THREE.WebGLRenderer | null {
  try {
    return new THREE.WebGLRenderer({ canvas, antialias: true })
  } catch {
    byId('place').textContent = texts.noWebgl
    return null
  }
}

function setUp(view: THREE.WebGLRenderer) {
  view.setPixelRatio(Math.min(devicePixelRatio, 2))
  view.shadowMap.enabled = true
  view.toneMapping = THREE.ACESFilmicToneMapping
  scene.add(new THREE.HemisphereLight(0xdfeaf5, 0x8d8a7a, 2.2), sun, sun.target)
  sun.castShadow = true
  sun.shadow.mapSize.set(4096, 4096)
  sun.shadow.normalBias = 0.05
  const resize = () => {
    view.setSize(innerWidth, innerHeight, false)
    camera.aspect = innerWidth / innerHeight
    camera.updateProjectionMatrix()
  }
  addEventListener('resize', resize)
  resize()
}

function placeSun(w: World) {
  const box = bounds(w.plot.grundstueck.grenze)
  const middle: [number, number] = [(box.minX + box.maxX) / 2, (box.minY + box.maxY) / 2]
  const reach = Math.hypot(box.maxX - box.minX, box.maxY - box.minY) / 2 + 10
  const target = toView([...middle, w.terrain(middle)])
  sun.target.position.copy(target)
  // Fixed afternoon sun from the south-west; real sun positions come later.
  sun.position.copy(target).add(new THREE.Vector3(-0.5, 0.9, 0.6).multiplyScalar(reach * 1.5))
  Object.assign(sun.shadow.camera, { left: -reach, right: reach, top: reach, bottom: -reach, near: 1, far: reach * 4 })
  sun.shadow.camera.updateProjectionMatrix()
}

function goToEntrance() {
  if (!world) return
  stand(startPose(world))
}

function stand(pose: Pose) {
  at = stood = pose
  eyes = pose.feet + EYES
  controls.heading = pose.heading
  controls.pitch = 0
}

/** Shows the current state; the viewer stays where they are. */
function show() {
  if (!state) return
  const ids = state.variants.map((v) => v.id)
  if (chosen === null || !ids.includes(chosen)) {
    chosen = state.activeVariant
    viewed = null
  }
  byId('project').textContent = state.name ?? ''
  document.title = state.name ? `${state.name} · Hausplaner` : 'Hausplaner'
  variantList.replaceChildren(
    ...(ids.length ? ids : ['']).map((id) => new Option(id || texts.noVariant, id, id === chosen, id === chosen)),
  )
  variantList.disabled = ids.length < 2
  drawingError = null
  showNotes()
  if (!state.plot) return
  try {
    draw(state.plot)
  } catch (error) {
    console.error(error)
    drawingError = (error as Error).message
    showNotes()
  }
}

const currentHouse = () => viewed?.house ?? state?.variants.find((v) => v.id === chosen)?.house ?? null

function draw(plot: Plot) {
  const nextWorld = createWorld(plot, currentHouse())
  const { surroundings, images } = state!
  const next = buildScene(nextWorld, surroundings, new Looks(surroundings, images, textures))
  textures.keepOnly(Object.values(images))
  world = nextWorld
  if (shown) {
    scene.remove(shown.group)
    disposeScene(shown.group)
  }
  shown = next
  scene.add(next.group)
  // Distant ground fades into the sky.
  const haze = new THREE.Color(surroundings?.himmel?.unten ?? 0xbcd3e6)
  scene.background = haze
  scene.fog = new THREE.Fog(haze, 80, 300)
  placeSun(world)
  if (stood) at = world.settle(stood)
  else goToEntrance()
}

function note(kind: 'error' | 'warning', title: string, lines: string[] = []) {
  const box = document.createElement('article')
  box.className = `note ${kind}`
  const heading = document.createElement('h2')
  heading.textContent = title
  box.append(heading)
  if (lines.length) {
    const list = document.createElement('ul')
    list.append(...lines.map((line) => Object.assign(document.createElement('li'), { textContent: line })))
    box.append(list)
  }
  return box
}

function showNotes() {
  const notes: HTMLElement[] = []
  if (!connected) notes.push(note('error', texts.disconnected))
  if (drawingError) notes.push(note('error', texts.drawing, [drawingError]))
  if (viewed) {
    const box = note('warning', viewed.comparing === undefined ? texts.viewing(viewed.label) : texts.comparing(viewed.label))
    box.append(button(texts.backToNow, () => view(null)))
    notes.push(box)
  }
  if (state) {
    if (!state.plot) notes.push(note('error', texts.nothingToShow))
    notes.push(...state.problems.map((p) => note('error', texts.problem(p.file, p.kept), p.messages)))
    notes.push(...state.warnings.map((w) => note('warning', texts.warning, [w])))
  }
  byId('notes').replaceChildren(...notes)
}

function view(old: ViewedState | null) {
  viewed = old
  show()
  panels.refresh()
}

const panels = new Panels()
panels.add(statesPanel(() => chosen, () => viewed, view))
const places = {
  state: () => state,
  variant: () => chosen,
  here: () => (world && at ? placeHere(world, at) : null),
  visit(place: Location) {
    const pose = world && visit(world, place)
    if (pose) stand(pose)
    return Boolean(pose)
  },
  reload: load,
}
panels.add(comparePanel({ state: () => state, variant: () => chosen, view, viewed: () => viewed }))
panels.add(areasPanel({ state: () => state, house: currentHouse }))
panels.add(floorsPanel(currentHouse))
panels.add(plansPanel(() => chosen, () => viewed))
panels.add(rulesPanel({ state: () => state, world: () => world }))
panels.add(pointsPanel(places))
panels.add(talksPanel(places))

let loading: Promise<void> = Promise.resolve()
function load(): Promise<void> {
  // One after another, so an older answer never replaces a newer one.
  loading = loading.then(async () => {
    try {
      const response = await fetch('/api/stand')
      if (!response.ok) throw new Error(String(response.status))
      state = (await response.json()) as AppState
      connected = true
    } catch (error) {
      console.error(error)
      connected = false
      return showNotes()
    }
    show()
    panels.refresh()
  })
  return loading
}

let before = performance.now()
function frame(now: number) {
  const seconds = Math.min(0.1, (now - before) / 1000)
  before = now
  if (world && at) {
    const by = stride(controls.pressed, controls.heading, controls.run, seconds)
    if (by[0] || by[1]) at = stood = world.move(at, by)
    const goal = at.feet + EYES
    eyes += (goal - eyes) * Math.min(1, seconds * 12)
    camera.position.copy(toView([at.x, at.y, eyes]))
    camera.rotation.set((controls.pitch * Math.PI) / 180, ((controls.heading - 90) * Math.PI) / 180, 0)
    shown?.distance?.position.copy(camera.position)
    byId('place').textContent = texts.place(placeName(world, at) ?? texts.outside, at.feet)
    renderer!.render(scene, camera)
  }
}

variantList.addEventListener('change', () => {
  chosen = variantList.value
  viewed = null
  show()
  panels.refresh()
  canvas.focus()
})
entrance.addEventListener('click', () => {
  goToEntrance()
  canvas.focus()
})

if (renderer) {
  setUp(renderer)
  // Sends a message on connecting and after every change.
  const events = new EventSource('/api/ereignisse')
  events.onmessage = () => void load()
  events.onerror = () => {
    connected = false
    showNotes()
  }
  renderer.setAnimationLoop(frame)
}
