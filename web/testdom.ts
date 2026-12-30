/** Just enough of a page for tests of panels: a tree of elements with text, properties and clicks. */
export class TestElement {
  readonly tagName: string
  readonly namespace: string | null
  children: (TestElement | string)[] = []
  className = ''
  hidden = false
  disabled = false
  inert = false
  value = ''
  checked = false
  onchange: (() => unknown) | null = null
  clientWidth = 1400
  clientHeight = 1000
  onclick: (() => unknown) | null = null
  readonly attributes = new Map<string, string>()
  readonly listeners = new Map<string, (event: unknown) => unknown>()

  constructor(tag: string, namespace: string | null = null) {
    this.tagName = tag
    this.namespace = namespace
  }
  get textContent(): string {
    return this.children.map((c) => (typeof c === 'string' ? c : c.textContent)).join('')
  }
  set textContent(text: string) {
    this.children = text ? [text] : []
  }
  get classList() {
    const names = () => new Set(this.className.split(' ').filter(Boolean))
    const change = (task: (all: Set<string>) => void) => {
      const all = names()
      task(all)
      this.className = [...all].join(' ')
    }
    return {
      add: (name: string) => change((all) => all.add(name)),
      remove: (name: string) => change((all) => all.delete(name)),
      contains: (name: string) => names().has(name),
      toggle: (name: string, on: boolean) => change((all) => (on ? all.add(name) : all.delete(name))),
    }
  }
  append(...children: (TestElement | string)[]) {
    this.children.push(...children)
  }
  replaceChildren(...children: (TestElement | string)[]) {
    this.children = children
  }
  setAttribute(name: string, value: string) {
    this.attributes.set(name, value)
  }
  toggleAttribute(name: string, on: boolean) {
    if (on) this.attributes.set(name, '')
    else this.attributes.delete(name)
  }
  setPointerCapture() {}
  /** Open as a popover. */
  popped = false
  matches(selector: string) {
    if (selector !== ':popover-open') throw new Error(`unknown selector ${selector}`)
    return this.popped
  }
  hidePopover() {
    this.popped = false
  }
  focused = false
  focus() {
    this.focused = true
  }
  addEventListener(name: string, listener: (event: unknown) => unknown) {
    this.listeners.set(name, listener)
  }
  click() {
    if (!this.disabled) return this.onclick?.()
  }
  /** All elements below this one with that tag. */
  all(tag: string): TestElement[] {
    return this.children.flatMap((c) => (typeof c === 'string' ? [] : [...(c.tagName === tag ? [c] : []), ...c.all(tag)]))
  }
  button(text: string): TestElement {
    const found = this.all('button').find((b) => b.textContent === text)
    if (!found) throw new Error(`no button ${text}`)
    return found
  }
}

export const testDocument = { createElement: (tag: string) => new TestElement(tag), createElementNS: (namespace: string, tag: string) => new TestElement(tag, namespace) }
