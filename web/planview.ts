import { FURNITURE_SIDES } from '../kern/dimensions.ts'
import { worldToHouse } from '../kern/house.ts'
import { storeyAt } from '../kern/place.ts'
import type { Vec2 } from '../kern/plane.ts'
import type { House, Storey } from '../kern/schema.ts'
import { format } from '../kern/texts.ts'
import type { Position, World } from '../kern/walk.ts'
import { button, el } from './dom.ts'
import { drawPlan, fit, furnitureAt, planModel, short, toHouse, zoom, type PlanModel, type Shape, type View } from './drawing.ts'
import { texts } from './texts.ts'

export interface Viewer {
  /** Null: outside the house. */
  storey: string | null
  /** In house coordinates; heading in degrees, counterclockwise from +x. */
  at: Vec2
  heading: number
}

export interface PlanSource {
  /** The house on screen, also an old state. */
  house(): House | null
  viewer(): Viewer | null
}

/** Where someone stands, as the plan of the house shows it. */
export function viewerIn(world: World, at: Position, heading: number): Viewer | null {
  if (!world.house) return null
  const { lage } = world.house
  return { storey: storeyAt(world, at)?.id ?? null, at: worldToHouse(lage, [at.x, at.y]), heading: heading - lage.drehung }
}

const SVG = 'http://www.w3.org/2000/svg'
/** Moving less than this many pixels is still a click. */
const CLICK = 4

function element(shape: Shape): SVGElement {
  const make = (tag: string, attributes: Record<string, string>) => {
    const node = document.createElementNS(SVG, tag) as SVGElement
    for (const [name, value] of Object.entries({ class: shape.look, ...attributes })) node.setAttribute(name, value)
    return node
  }
  const round = (n: number) => String(Math.round(n * 10) / 10)
  if (shape.kind === 'path') {
    return make('path', { d: shape.lines.map((line) => `M${line.map((p) => p.map(round).join(' ')).join('L')}${shape.closed ? 'Z' : ''}`).join('') })
  }
  const [x, y] = shape.at.map(round) as [string, string]
  const node = make('text', { x, y, 'font-size': String(shape.size), ...(shape.turn && { transform: `rotate(${round(shape.turn)} ${x} ${y})` }) })
  node.textContent = shape.text
  return node
}

/** The storey on the ground: the one whose floor is nearest to that of the ground floor. */
const groundStorey = ({ geschosse }: House): Storey => geschosse.reduce((best, g) => (Math.abs(g.hoehe_ok) < Math.abs(best.hoehe_ok) ? g : best))

/** Floor plans of the house on screen, one storey at a time. */
export class PlanView {
  shown = false
  readonly #root: HTMLElement
  readonly #source: PlanSource
  readonly #page = document.createElementNS(SVG, 'svg') as SVGSVGElement
  readonly #storeys = el('div', { className: 'row' })
  readonly #info = el('p', { className: 'plan-info' })
  readonly #heights = el('input', { type: 'checkbox', checked: true, onchange: () => this.#draw() })
  readonly #all = el('input', { type: 'checkbox', onchange: () => this.#draw() })
  #storey: string | null = null
  #chosen: string | null = null
  #view: View | null = null
  #waiting = false
  /** The model of the storey on screen; null when it cannot be drawn. */
  #model: PlanModel | null = null
  #calculated: { house: House; storey: string } | null = null

  constructor(root: HTMLElement, source: PlanSource) {
    this.#root = root
    this.#source = source
    this.#storeys.setAttribute('role', 'group')
    this.#storeys.setAttribute('aria-label', texts.planStorey)
    this.#info.setAttribute('role', 'status')
    const tools = el(
      'div', { className: 'plan-tools' },
      el('div', { className: 'row' }, this.#storeys,
        el('label', {}, this.#all, ` ${texts.planAllFurniture}`), el('label', {}, this.#heights, ` ${texts.planHeights}`),
        button('−', () => this.#zoomBy(1 / 1.3)), button('+', () => this.#zoomBy(1.3)), button(texts.planFit, () => this.#fit())),
      this.#info,
    )
    root.append(this.#page, tools)
    this.#listen()
  }

  /** Opens on the storey where the viewer stands. */
  open() {
    const house = this.#source.house()
    this.shown = true
    this.#root.hidden = false
    this.#storey = this.#source.viewer()?.storey ?? (house && groundStorey(house).id)
    this.#chosen = null
    this.#view = null
    this.update()
  }

  close() {
    this.shown = false
    this.#root.hidden = true
  }

  /** After every change of the project, the variant or the state on screen. */
  update() {
    if (!this.shown) return
    const house = this.#source.house()
    if (house && !house.geschosse.some((g) => g.id === this.#storey)) {
      this.#storey = groundStorey(house).id
      this.#view = null
    }
    const storey = house?.geschosse.find((g) => g.id === this.#storey)
    this.#storeys.replaceChildren(...(house?.geschosse ?? []).map((g) => {
      const choose = button(short(g.name), () => this.#choose(g.id))
      choose.setAttribute('aria-pressed', String(g === storey))
      return choose
    }))
    if (!house || !storey) {
      this.#model = this.#calculated = null
      return this.#say(texts.planNoHouse)
    }
    if (!storey.moebel.some((f) => f.id === this.#chosen)) this.#chosen = null
    if (this.#calculated?.house !== house || this.#calculated.storey !== storey.id) {
      this.#calculated = { house, storey: storey.id }
      try {
        this.#model = planModel(house, storey)
      } catch (error) {
        console.error(error)
        this.#model = null
      }
    }
    this.#draw()
  }

  #choose(storey: string) {
    this.#storey = storey
    this.#chosen = null
    // Storeys lie above each other, so the view stays: that makes them easy to compare.
    this.update()
  }

  /** Only a message, no plan. */
  #say(message: string) {
    this.#page.replaceChildren()
    this.#info.textContent = message
  }

  #size(): [number, number] {
    return [this.#root.clientWidth, this.#root.clientHeight]
  }

  #draw() {
    if (!this.shown) return
    const model = this.#model
    if (!model) return this.#calculated ? this.#say(texts.planFailed) : undefined
    try {
      const size = this.#size()
      this.#view ??= fit(model.plan.box, size)
      const viewer = this.#source.viewer()
      const here = viewer && (viewer.storey ?? groundStorey(this.#calculated!.house).id) === model.storey.id
      const { shapes, hidden } = drawPlan(model, this.#view, {
        size, chosen: this.#chosen, allFurniture: this.#all.checked, heights: this.#heights.checked, viewer: here ? viewer : null,
      })
      this.#page.replaceChildren(...shapes.map(element))
      this.#info.textContent = [this.#furnitureText(model) ?? `${texts.planUnits}.`, hidden ? texts.planHidden(hidden) : ''].join(' ').trim()
    } catch (error) {
      console.error(error)
      this.#say(texts.planFailed)
    }
  }

  /** The mouse moves more often than the page is shown. */
  #drawSoon() {
    if (this.#waiting) return
    this.#waiting = true
    requestAnimationFrame(() => {
      this.#waiting = false
      this.#draw()
    })
  }

  #furnitureText({ storey, gaps }: PlanModel): string | null {
    const f = storey.moebel.find((m) => m.id === this.#chosen)
    if (!f) return null
    const found = gaps(f.id)
    const sides = FURNITURE_SIDES.map((side) => `${texts.planSides[side]} ${found[side] ? format(found[side].length) : texts.planNothing}`)
    return `${texts.planFurniture(short(f.name), format(f.breite), format(f.tiefe), format(f.hoehe), sides.join(' · '))}.`
  }

  #zoomBy(factor: number, at?: Vec2) {
    if (!this.#view) return
    const [width, height] = this.#size()
    this.#view = zoom(this.#view, factor, at ?? [width / 2, height / 2])
    this.#drawSoon()
  }

  #fit() {
    this.#view = null
    this.#draw()
  }

  #listen() {
    const page = this.#page
    let last: Vec2 | null = null
    let moved = 0
    page.addEventListener('pointerdown', (event) => {
      if (event.button !== 0) return
      last = [event.clientX, event.clientY]
      moved = 0
      page.setPointerCapture(event.pointerId)
    })
    page.addEventListener('pointermove', (event) => {
      if (!last || !this.#view) return
      const [dx, dy] = [event.clientX - last[0], event.clientY - last[1]]
      last = [event.clientX, event.clientY]
      moved += Math.abs(dx) + Math.abs(dy)
      if (moved <= CLICK) return
      this.#view = { ...this.#view, x: this.#view.x + dx, y: this.#view.y + dy }
      this.#drawSoon()
    })
    page.addEventListener('pointerup', (event) => {
      if (last && moved <= CLICK && this.#view && this.#model) {
        const id = furnitureAt(this.#model.storey, toHouse(this.#view, [event.clientX, event.clientY]))
        // A second click on the same furniture lets it go.
        this.#chosen = id === this.#chosen ? null : id
        this.#draw()
      }
      last = null
    })
    page.addEventListener('pointercancel', () => { last = null })
    page.addEventListener('wheel', (event) => {
      event.preventDefault()
      // Lines instead of pixels in some browsers.
      const way = event.deltaY * (event.deltaMode === 1 ? 30 : 1)
      this.#zoomBy(Math.exp(-Math.max(-300, Math.min(300, way)) / 500), [event.clientX, event.clientY])
    }, { passive: false })
    addEventListener('resize', () => this.#draw())
  }
}
