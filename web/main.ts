import {
  AlignVerticalSpaceAround, Box, ChartColumn, Columns2, DoorOpen, DraftingCompass, Eye, FileDown, Footprints, History, House,
  Layers, Lightbulb, ListChecks, Map as MapIcon, MapPin, MessagesSquare, NotebookPen, Ruler, Share, SquareDashed, StickyNote, Sun, Trash2,
  Wrench,
} from 'lucide'
import * as THREE from 'three'
import { placeName } from '../kern/place.ts'
import { createWorld, startPose, type Pose, type Position, type World } from '../kern/walk.ts'
import type { Location } from '../kern/notes.ts'
import { partOf, pinned, spotOf } from '../kern/pins.ts'
import { placeHere, visit } from '../kern/visit.ts'
import type { Plot } from '../kern/schema.ts'
import type { AppState, StoredPoint } from '../server/load.ts'
import { Address, lightMark } from './address.ts'
import { advicePanel } from './advice.ts'
import { api } from './api.ts'
import { Menu } from './bar.ts'
import { comparePanel } from './compare.ts'
import { Controls, stride } from './controls.ts'
import { Daylight, type Progress } from './daylight.ts'
import { button, byId, el } from './dom.ts'
import { Looks, TextureStore } from './looks.ts'
import { NoteCard } from './notecard.ts'
import { Panels } from './panels.ts'
import { PinTool, pinKey } from './pinning.ts'
import { Pins, type Target } from './pins.ts'
import { pointsPanel, talksPanel } from './points.ts'
import { areasPanel } from './areas.ts'
import { floorsPanel } from './floors.ts'
import { firstChoice, lightPanel, positionFor } from './light.ts'
import { keyFor, MeasureTool } from './measuring.ts'
import { plansPanel } from './plans.ts'
import { PlanView, viewerIn } from './planview.ts'
import { rulesPanel } from './rules.ts'
import { buildScene, disposeScene, toView, type Built } from './scene.ts'
import { houseOnScreen, statesPanel, type ViewedState } from './states.ts'
import { texts } from './texts.ts'
import { eyeHeight, verticalAngle } from './view.ts'

const canvas = byId<HTMLCanvasElement>('view')

const bar = byId('menus')
const menus = {
  design: new Menu(bar, texts.menus.design, DraftingCompass),
  move: new Menu(bar, texts.menus.move, Footprints),
  tools: new Menu(bar, texts.menus.tools, Wrench),
  analysis: new Menu(bar, texts.menus.analysis, ChartColumn),
  notes: new Menu(bar, texts.menus.notes, NotebookPen),
  export: new Menu(bar, texts.menus.export, Share),
}
const variantList = el('select')
menus.design.field(texts.variant, House, variantList)
// The bar may take several lines; notes and panels start below it.
new ResizeObserver(() => document.body.style.setProperty('--below-bar', `${byId('bar').getBoundingClientRect().bottom + 12}px`)).observe(byId('bar'))

byId('help').textContent = texts.help
byId('place').textContent = texts.loading

let state: AppState | null = null
let connected = true
let drawingError: string | null = null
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
const camera = new THREE.PerspectiveCamera(60, 1, 0.05, 600)
camera.rotation.order = 'YXZ'
let daylight: Daylight | null = null
const choice = firstChoice()
const controls = new Controls(canvas)
const pins = new Pins(canvas, scene, camera)
const measuring = new MeasureTool(canvas, scene, camera, showMeasures)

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
    camera.fov = verticalAngle(camera.aspect)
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
  document.body.dataset.licht = lightMark(progress)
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
  eyes = world ? eyeHeight(pose.feet, world.ceiling(pose)) : pose.feet
  controls.heading = pose.heading
  controls.pitch = 0
}

const address = new Address({
  hash: () => location.hash,
  variants: () => state?.variants.map((v) => v.id) ?? [],
  shown: () => (viewed ? null : chosen),
  choose,
  world: () => world,
  stand(view) {
    stand(view)
    controls.pitch = view.pitch
    if (plan.shown) showPlan(false)
  },
  marks: document.body.dataset,
  changed: showNotes,
})

/** Shows the current state of a variant. */
function choose(variant: string) {
  chosen = variant
  viewed = null
  show()
  panels.refresh()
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
  byId('chosen').textContent = chosen === null ? '' : texts.chosenVariant(chosen)
  document.title = state.name ? `${state.name} · Hausplaner` : 'Hausplaner'
  variantList.replaceChildren(
    ...(ids.length ? ids : ['']).map((id) => new Option(id || texts.noVariant, id, id === chosen, id === chosen)),
  )
  variantList.disabled = ids.length < 2
  drawingError = null
  showNotes()
  if (viewed) pinTool.stop()
  if (!state.plot) return plan.update()
  try {
    draw(state.plot)
    pins.show(pinned(state.points, chosen))
  } catch (error) {
    console.error(error)
    drawingError = (error as Error).message
    showNotes()
  }
  showPinEntries()
  plan.update()
}

const currentHouse = () => houseOnScreen(state?.variants, chosen, viewed)

/** What is on screen; the light need not be calculated again while it stays the same. */
let drawn = ''

function draw(plot: Plot) {
  const what = JSON.stringify([plot, currentHouse(), state?.place, state?.surroundings, state?.models, state?.images])
  if (world && what === drawn) return
  const nextWorld = createWorld(plot, currentHouse())
  const { surroundings, images, models } = state!
  const next = buildScene(nextWorld, surroundings, models, new Looks(surroundings, images, textures, () => daylight?.renewShadows()))
  textures.keepOnly(Object.values(images))
  world = nextWorld
  if (shown) {
    scene.remove(shown.group)
    if (shown.distance) scene.remove(shown.distance)
    disposeScene(shown)
  }
  shown = next
  pins.use(nextWorld, next)
  measuring.use(next)
  showHeights()
  scene.add(next.group)
  if (next.distance) scene.add(next.distance)
  light()
  if (stood) at = world.settle(stood)
  else goToEntrance()
  drawn = what
}

/** Only houses with a sloping roof have such lines. */
function showHeights() {
  showHeightsEntry()
  if (shown?.heights) shown.heights.visible = heightsOn
}

function showMeasures() {
  clearEntry.hidden = plan.shown || measuring.count === 0
  // The plan has its own dimensions.
  measureEntry.hidden = plan.shown
  clearEntry.show(texts.removeMeasures(measuring.count), Trash2)
}

/** While measuring, the pointer stays free and a click sets a point. */
function measure(on: boolean) {
  if (on && document.pointerLockElement) document.exitPointerLock()
  if (on) pinTool.stop()
  measuring.switch(on)
  canvas.classList.toggle('measuring', on)
  measureEntry.press(on, true)
  byId('help').textContent = on ? texts.measureHelp : texts.help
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
  if (address.error) notes.push(note('warning', address.error))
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

const plan = new PlanView(byId('plan'), { house: currentHouse, viewer: () => (world && at ? viewerIn(world, at, controls.heading) : null) })

menus.move.entry(texts.entrance, DoorOpen, () => {
  goToEntrance()
  if (plan.shown) showPlan(false)
  canvas.focus()
})
const planEntry = menus.move.entry(texts.plan2d, MapIcon, () => showPlan(!plan.shown))
let heightsOn = true
const heightsEntry = menus.move.entry(texts.heightLines, AlignVerticalSpaceAround, () => {
  heightsOn = !heightsOn
  heightsEntry.press(heightsOn)
  showHeights()
  canvas.focus()
})
heightsEntry.press(heightsOn)
const measureEntry = menus.tools.entry(texts.measure, Ruler, () => {
  measure(!measuring.active)
  canvas.focus()
})
measureEntry.press(false, true)
measureEntry.button.title = texts.measureHint
const clearEntry = menus.tools.entry('', Trash2, () => {
  measuring.clear()
  canvas.focus()
})
clearEntry.hidden = true

/** The plan has a switch of its own. */
function showHeightsEntry() {
  heightsEntry.hidden = plan.shown || !shown?.heights?.children.length
}

const describe = ({ part, ort }: Target) => {
  const kind = part !== null && world?.house ? partOf(world.house, part) : null
  if (kind) return texts.pinTarget(kind.kind, kind.name ?? part!)
  return 'geschoss' in ort ? texts.pinAir : texts.pinOutside
}
const pinTool = new PinTool(byId('pinning'), pins, describe, () => {
  canvas.classList.toggle('pinning', pinTool.active)
  pinEntry.press(pinTool.active, true)
  if (!plan.shown) byId('help').textContent = pinTool.active ? texts.pinHelp : texts.help
})
const card = new NoteCard(byId('note'), {
  save: api.savePoint,
  reload: load,
  variant: () => chosen,
  edit(point) {
    panels.show(points)
    points.edit(point)
  },
  move: pin,
  closed: () => canvas.focus(),
})

/** The elements of an old state may no longer exist. */
const canPin = () => !viewed && Boolean(world)

const pinEntry = menus.notes.entry(texts.pinNote, StickyNote, () => (pinTool.active ? pinTool.stop() : pin(null)))
pinEntry.press(false, true)
const pinsEntry = menus.notes.entry(texts.notesShown, Eye, () => {
  showPins(!pins.visible)
  canvas.focus()
})
pinsEntry.press(true)

function showPinEntries() {
  pinsEntry.hidden = pinEntry.hidden = plan.shown
  pinEntry.button.disabled = !canPin()
  pinEntry.button.title = viewed ? texts.pinOldState : texts.pinNoteHint
}

function showPins(on: boolean) {
  pins.visible = on
  pinsEntry.press(on)
  showCross()
}

/** Chooses the place of a note, a new one or `point`. */
function pin(point: StoredPoint | null) {
  if (!canPin()) return
  if (card.busy) return card.remind()
  card.close()
  if (plan.shown) showPlan(false)
  if (document.pointerLockElement) document.exitPointerLock()
  if (measuring.active) measure(false)
  showPins(true)
  pinTool.start(point)
  canvas.focus()
}

controls.tap = (x, y) => {
  if (measuring.active) {
    measuring.tap(x, y)
    return true
  }
  if (pinTool.active) {
    const chosenPlace = pinTool.tap(x, y, controls.run)
    if (chosenPlace?.moving) void card.change(chosenPlace.moving, { ort: chosenPlace.target.ort })
    else if (chosenPlace) card.write(chosenPlace.target.ort, describe(chosenPlace.target))
    return true
  }
  const point = pins.at(x, y)
  if (!point) return false
  if (document.pointerLockElement) document.exitPointerLock()
  if (card.busy) card.remind()
  else card.open(point)
  return true
}

function showCross() {
  byId('cross').hidden = document.pointerLockElement !== canvas || !pins.visible
}

/** Switches between walking and the floor plan. The viewer stays where they are. */
function showPlan(on: boolean) {
  if (measuring.active) measure(false)
  if (on) plan.open()
  else plan.close()
  if (on && document.pointerLockElement) document.exitPointerLock()
  if (on) pinTool.stop()
  showHeightsEntry()
  if (on) planEntry.show(texts.view3d, Box)
  else planEntry.show(texts.plan2d, MapIcon)
  showMeasures()
  showPinEntries()
  byId('help').textContent = on ? texts.planHelp : texts.help
  if (!on) canvas.focus()
}

const panels = new Panels()
const lights = lightPanel({ place: () => state?.place ?? null, world: () => world }, choice, light)
panels.add(statesPanel(() => chosen, () => viewed, view), menus.design, History)
const places = {
  state: () => state,
  variant: () => chosen,
  here: () => (world && at ? placeHere(world, at) : null),
  visit(place: Location) {
    const pose = world && visit(world, place)
    if (pose) {
      stand(pose)
      controls.pitch = pose.pitch ?? 0
    }
    if (pose && plan.shown) showPlan(false)
    return Boolean(pose)
  },
  reload: load,
  pin,
  has: (place: Location) => !world || spotOf(world, place) !== null,
}
panels.add(comparePanel({ state: () => state, variant: () => chosen, view, viewed: () => viewed }), menus.design, Columns2)
panels.add(areasPanel({ state: () => state, house: currentHouse }), menus.analysis, SquareDashed)
panels.add(floorsPanel(currentHouse), menus.analysis, Layers)
panels.add(lights, menus.tools, Sun)
panels.add(plansPanel(() => chosen, () => viewed), menus.export, FileDown)
panels.add(rulesPanel({ state: () => state, world: () => world }), menus.analysis, ListChecks)
panels.add(advicePanel({ house: currentHouse, world: () => world, visit: places.visit }), menus.analysis, Lightbulb)
const points = pointsPanel(places)
panels.add(points, menus.notes, MapPin)
panels.add(talksPanel(places), menus.notes, MessagesSquare)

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
    card.refresh(state.points)
    address.arrive()
  })
  return loading
}

let before = performance.now()
function frame(now: number) {
  const seconds = Math.min(0.1, (now - before) / 1000)
  before = now
  // Hidden behind the plan nothing moves, and drawing it would only cost power.
  if (plan.shown) return
  if (world && at) {
    const by = stride(controls.pressed, controls.heading, controls.run, seconds)
    if (by[0] || by[1]) at = stood = world.move(at, by)
    const goal = eyeHeight(at.feet, world.ceiling(at))
    eyes += (goal - eyes) * Math.min(1, seconds * 12)
    camera.position.copy(toView([at.x, at.y, eyes]))
    camera.rotation.set((controls.pitch * Math.PI) / 180, ((controls.heading - 90) * Math.PI) / 180, 0)
    const place = placeName(world, at)
    byId('place').textContent = texts.place(place ?? texts.outside, at.feet)
    daylight!.look(place === null, seconds)
    shown?.distance?.position.copy(camera.position)
    daylight!.shadows(camera)
    pins.frame()
    if (pinTool.active) pinTool.frame([shown?.group.id, ...camera.position, ...camera.rotation, camera.aspect].join(' '), controls.run)
    measuring.frame()
    renderer!.render(scene, camera)
  }
}

variantList.addEventListener('change', () => {
  menus.design.close()
  choose(variantList.value)
  canvas.focus()
})

canvas.addEventListener('pointermove', (event) => (pinTool.pointer = [event.clientX, event.clientY]))
canvas.addEventListener('pointerleave', () => (pinTool.pointer = null))
canvas.addEventListener('wheel', (event) => pinTool.active && pinTool.wheel(event.deltaY), { passive: true })
document.addEventListener('pointerlockchange', showCross)
addEventListener('keydown', (event) => {
  if (plan.shown) return
  const pinning = pinKey(event, pinTool.active)
  if (pinning === 'stop' || (pinning === 'toggle' && pinTool.active)) return pinTool.stop()
  if (pinning === 'toggle') {
    // The letter would end up in the card.
    event.preventDefault()
    return pin(null)
  }
  const key = keyFor(event, measuring.active)
  if (key === 'toggle') measure(!measuring.active)
  if (key === 'cancel') measuring.cancel()
  if (key === 'last') measuring.removeLast()
})

if (renderer) {
  setUp(renderer)
  // Sends a message on connecting and after every change.
  const events = new EventSource('/api/ereignisse')
  events.onmessage = () => void load()
  addEventListener('hashchange', () => address.follow())
  events.onerror = () => {
    connected = false
    showNotes()
  }
  renderer.setAnimationLoop(frame)
}
