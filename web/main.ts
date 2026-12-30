import * as THREE from 'three'
import { placeName } from '../kern/place.ts'
import { parseViewpoint, poseFor } from '../kern/viewpoint.ts'
import { createWorld, startPose, type Pose, type Position, type World } from '../kern/walk.ts'
import type { Location } from '../kern/notes.ts'
import { placeHere, visit } from '../kern/visit.ts'
import type { Plot } from '../kern/schema.ts'
import type { AppState } from '../server/load.ts'
import { advicePanel } from './advice.ts'
import { comparePanel } from './compare.ts'
import { Controls, stride } from './controls.ts'
import { Daylight, type Progress } from './daylight.ts'
import { button, byId } from './dom.ts'
import { Looks, TextureStore } from './looks.ts'
import { Panels } from './panels.ts'
import { pointsPanel, talksPanel } from './points.ts'
import { areasPanel } from './areas.ts'
import { floorsPanel } from './floors.ts'
import { firstChoice, lightPanel, positionFor } from './light.ts'
import { plansPanel } from './plans.ts'
import { rulesPanel } from './rules.ts'
import { buildScene, disposeScene, toView, type Built } from './scene.ts'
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
let viewpointError: string | null = null
let chosen: string | null = null
/** An old state shown instead of the current one. */
let viewed: ViewedState | null = null
let world: World | null = null
let shown: Built | null = null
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
let daylight: Daylight | null = null
const choice = firstChoice()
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
  view.toneMapping = THREE.AgXToneMapping
  daylight = new Daylight(view, scene, showProgress)
  const resize = () => {
    view.setSize(innerWidth, innerHeight, false)
    camera.aspect = innerWidth / innerHeight
    camera.updateProjectionMatrix()
  }
  addEventListener('resize', resize)
  resize()
}

/** Calculates the light anew, after a change of the model or of date, time and sky. */
function light() {
  if (world && shown) daylight?.show(world, shown, choice.sky, positionFor(state?.place ?? null, choice))
}

function showProgress(progress: Progress) {
  // For `npm run bild`.
  document.body.dataset.licht = String(progress.kind === 'failed' ? -1 : progress.kind === 'done' ? 1 : progress.share)
  lights.progress(progress)
  const badge = byId('light')
  badge.hidden = progress.kind === 'done'
  badge.textContent = progress.kind === 'failed' ? texts.progress('failed', 0) : texts.previewBadge(progress.share)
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

/** Goes to the viewpoint in the address, if there is one (docs/architekt-mit-claude.md). */
function followAddress() {
  const address = location.hash
  viewpointError = address.length > 1 ? goTo(address.slice(1)) : null
  // For `npm run bild`, which waits for its viewpoint.
  Object.assign(document.body.dataset, { ansicht: address, fehler: viewpointError ?? '' })
  showNotes()
}

/** Returns what is wrong with the viewpoint. */
function goTo(text: string): string | null {
  const read = parseViewpoint(text)
  if (!read.ok) return read.errors.join(' ')
  const { variant } = read.value
  if (variant !== null && (variant !== chosen || viewed)) {
    if (!state?.variants.some((v) => v.id === variant)) return texts.variantUnknown(variant)
    chosen = variant
    viewed = null
    show()
    panels.refresh()
  }
  const view = world && poseFor(world, read.value)
  if (!view) return texts.placeMissing
  stand(view)
  controls.pitch = view.pitch
  return null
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

/** What is on screen; the light need not be calculated again while it stays the same. */
let drawn = ''

function draw(plot: Plot) {
  const what = JSON.stringify([plot, currentHouse(), state?.place, state?.surroundings, state?.images])
  if (world && what === drawn) return
  const nextWorld = createWorld(plot, currentHouse())
  const { surroundings, images } = state!
  const next = buildScene(nextWorld, surroundings, new Looks(surroundings, images, textures, () => daylight?.renewShadows()))
  textures.keepOnly(Object.values(images))
  world = nextWorld
  if (shown) {
    scene.remove(shown.group)
    if (shown.distance) scene.remove(shown.distance)
    disposeScene(shown)
  }
  shown = next
  scene.add(next.group)
  if (next.distance) scene.add(next.distance)
  light()
  if (stood) at = world.settle(stood)
  else goToEntrance()
  drawn = what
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
  if (viewpointError) notes.push(note('warning', viewpointError))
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
const lights = lightPanel({ place: () => state?.place ?? null, world: () => world }, choice, light)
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
panels.add(lights)
panels.add(plansPanel(() => chosen, () => viewed))
panels.add(rulesPanel({ state: () => state, world: () => world }))
panels.add(advicePanel({ house: currentHouse, world: () => world, visit: places.visit }))
panels.add(pointsPanel(places))
panels.add(talksPanel(places))

let arrived = false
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
    // Only once: later changes of the project leave the viewer where they are.
    if (!arrived && world) {
      arrived = true
      followAddress()
    }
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
    const place = placeName(world, at)
    byId('place').textContent = texts.place(place ?? texts.outside, at.feet)
    daylight!.look(place === null, seconds)
    shown?.distance?.position.copy(camera.position)
    daylight!.shadows(camera)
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
  addEventListener('hashchange', followAddress)
  events.onerror = () => {
    connected = false
    showNotes()
  }
  renderer.setAnimationLoop(frame)
}
