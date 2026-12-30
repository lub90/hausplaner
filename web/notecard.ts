import { splitNote, type Location } from '../kern/notes.ts'
import type { StoredPoint } from '../server/load.ts'
import type { PointInput } from '../server/points.ts'
import { button, el } from './dom.ts'
import { texts } from './texts.ts'

interface App {
  save(file: string | null, revision: string | null, input: PointInput): Promise<{ id: string }>
  /** Fetches the project again. */
  reload(): Promise<void>
  variant(): string | null
  /** Opens the form with all fields. */
  edit(point: StoredPoint): void
  /** Lets the user choose another place. */
  move(point: StoredPoint): void
  closed(): void
}

const inputOf = ({ titel, status, mit, prioritaet, regeln, varianten, ort, text }: StoredPoint): PointInput => ({ titel, status, mit, prioritaet, regeln, varianten, ort, text })

/** The card beside the view for one note: writing a new one, or reading and changing one that hangs there. */
export class NoteCard {
  readonly #box: HTMLElement
  readonly #app: App
  readonly #message = el('p', { className: 'message' })
  #writing: HTMLTextAreaElement | null = null
  #point: StoredPoint | null = null
  #saving = false

  constructor(box: HTMLElement, app: App) {
    this.#box = box
    this.#app = app
    this.#message.setAttribute('role', 'status')
  }

  /** Whether a text would get lost. */
  get busy() {
    return this.#saving || Boolean(this.#writing?.value.trim())
  }

  /** Says why nothing else can be opened now. */
  remind() {
    if (!this.#saving) this.#say(texts.noteUnsaved, true)
  }

  write(ort: Location, where: string) {
    const [text, variant] = [el('textarea', { rows: 4 }), this.#app.variant()]
    text.setAttribute('aria-label', texts.noteText)
    const save = button(texts.save, () => {
      const note = splitNote(text.value)
      if (!note) return this.#say(texts.noteEmpty, true)
      return this.#save(null, { ...note, status: 'offen', mit: [texts.noteContact], prioritaet: 'mittel', regeln: [], varianten: variant === null ? [] : [variant], ort })
    })
    this.#show(texts.newNote, [el('small', { textContent: where }), text], [save, button(texts.cancel, () => this.close())])
    this.#writing = text
    text.focus()
  }

  open(point: StoredPoint) {
    const locked = { disabled: !point.current, title: point.current ? '' : texts.faultyFile }
    this.#show(
      `${point.id} ${point.titel}`,
      [
        el('small', { textContent: [texts.statuses[point.status], texts.priorities[point.prioritaet], point.mit.join(', '), texts.since(point.angelegt)].join(' · ') }),
        point.text.trim() !== '' && el('p', { className: 'text', textContent: point.text.trim() }),
      ],
      [
        button(texts.noteDone, () => this.change(point, { status: 'geklaert' }), locked),
        button(texts.edit, () => (this.close(), this.#app.edit(point)), locked),
        button(texts.noteMove, () => (this.close(), this.#app.move(point)), locked),
        button(texts.noteDetach, () => this.change(point, { ort: null }), { ...locked, title: locked.title || texts.noteDetachHint }),
      ],
    )
    this.#point = point
  }

  /** Changes a note; the card shows it when that fails. */
  change(point: StoredPoint, change: Partial<PointInput>): Promise<void> {
    if (this.#point?.file !== point.file) this.open(point)
    return this.#save(point, { ...inputOf(point), ...change })
  }

  /** After every change of the project. A text that is being written stays. */
  refresh(points: StoredPoint[]) {
    if (!this.#point || this.#saving) return
    const now = points.find((p) => p.file === this.#point!.file)
    if (!now) this.close()
    else if (JSON.stringify(now) !== JSON.stringify(this.#point)) this.open(now)
  }

  /** Not while saving: the text and an error message would be lost. */
  close() {
    if (this.#box.hidden || this.#saving) return
    this.#box.hidden = true
    this.#box.replaceChildren()
    this.#writing = this.#point = null
    this.#app.closed()
  }

  async #save(point: StoredPoint | null, input: PointInput) {
    if (this.#saving) return
    const working = (on: boolean) => {
      this.#saving = on
      // The card itself stays usable, or clicks on it would reach the view behind it.
      for (const part of this.#box.children) (part as HTMLElement).inert = on
    }
    working(true)
    this.#say(texts.working)
    try {
      await this.#app.save(point?.file ?? null, point?.revision ?? null, input)
      await this.#app.reload()
      working(false)
      this.close()
    } catch (error) {
      working(false)
      this.#say((error as Error).message, true)
      this.#writing?.focus()
    }
  }

  #show(title: string, body: (HTMLElement | false)[], buttons: HTMLButtonElement[]) {
    this.#writing = this.#point = null
    this.#say('')
    const close = button('×', () => this.close(), { title: texts.close, className: 'close' })
    this.#box.replaceChildren(
      el('header', {}, el('h2', { textContent: title }), close),
      ...body.filter((part) => part !== false), el('div', { className: 'row' }, ...buttons), this.#message,
    )
    this.#box.hidden = false
  }

  #say(text: string, error = false) {
    this.#message.textContent = text
    this.#message.className = error ? 'message error' : 'message'
  }
}
