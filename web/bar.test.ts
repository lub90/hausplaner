import { Box, House, Sun } from 'lucide'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { Menu } from './bar.ts'
import { Panels, type Panel } from './panels.ts'
import { TestElement, testDocument } from './testdom.ts'

let page: Record<string, TestElement>
beforeEach(() => {
  page = { panel: new TestElement('aside') }
  vi.stubGlobal('document', { ...testDocument, getElementById: (id: string) => page[id] })
})
afterEach(() => vi.unstubAllGlobals())

function menu(title = 'Werkzeuge') {
  const bar = new TestElement('nav')
  const made = new Menu(bar as unknown as HTMLElement, title, House)
  const [group, list] = bar.children as [TestElement, TestElement]
  return { made, group, list }
}
const press = (list: TestElement, key: string, target: TestElement) => {
  const event = { key, target, preventDefault: vi.fn(), stopPropagation: vi.fn() }
  list.listeners.get('keydown')!(event)
  return event
}
const shapes = (e: TestElement) => e.all('svg')[0]!.children.map((c) => (c as TestElement).tagName)

describe('menu', () => {
  it('has an icon and a text on group and entry, and the group opens its own list', () => {
    const [a, b] = [menu('A'), menu('B')]
    a.made.entry('Licht', Sun, () => {})
    expect(a.group.textContent).toBe('A')
    expect(shapes(a.group)).toEqual(House.map(([tag]) => tag))
    expect(shapes(a.list.button('Licht'))).toEqual(Sun.map(([tag]) => tag))
    expect(a.list.attributes.get('popover')).toBe('auto')
    expect(a.group.attributes.get('popovertarget')).toBe((a.list as any).id)
    expect((a.list as any).id).not.toBe((b.list as any).id)
  })

  it('closes on choosing an entry, before the entry acts', () => {
    const { made, list } = menu()
    const seen: boolean[] = []
    made.entry('Licht', Sun, () => seen.push(list.popped))
    list.popped = true
    list.button('Licht').click()
    expect(seen).toEqual([false])
  })

  it('holds a list of choices with icon and text, which keeps its arrow keys', () => {
    const { made, list } = menu()
    const choices = new TestElement('select')
    made.field('Variante', House, choices as unknown as HTMLElement)
    made.entry('a', Sun, () => {})
    const [label] = list.all('label') as [TestElement]
    expect(label.textContent).toBe('Variante')
    expect(shapes(label)).toEqual(House.map(([tag]) => tag))
    expect(label.all('select')).toEqual([choices])
    list.popped = true
    expect(press(list, 'ArrowDown', choices).preventDefault).not.toHaveBeenCalled()
    expect(list.button('a').focused).toBe(false)
  })

  it('changes text and icon of an entry', () => {
    const { made, list } = menu()
    const entry = made.entry('Licht', Sun, () => {})
    entry.show('3D-Ansicht', Box)
    expect(list.all('button')).toHaveLength(1)
    expect(shapes(list.button('3D-Ansicht'))).toEqual(Box.map(([tag]) => tag))
  })

  it('says whether an entry is switched on', () => {
    const { made, list } = menu()
    const entry = made.entry('Linien', Sun, () => {})
    expect(list.button('Linien').attributes.has('aria-pressed')).toBe(false)
    entry.press(true)
    expect(list.button('Linien').attributes.get('aria-pressed')).toBe('true')
    entry.press(false)
    expect(list.button('Linien').attributes.get('aria-pressed')).toBe('false')
  })

  it('moves with the arrow keys, around the ends and past hidden entries, without walking', () => {
    const { made, group, list } = menu()
    const [first, , last] = ['a', 'b', 'c'].map((name) => made.entry(name, Sun, () => {}))
    list.popped = true
    const [a, b, c] = list.all('button') as [TestElement, TestElement, TestElement]
    made.entry('d', Sun, () => {}).hidden = true
    for (const [key, from, to] of [['ArrowDown', a, b], ['ArrowUp', a, c], ['ArrowDown', c, a], ['ArrowUp', c, b]] as const) {
      to.focused = false
      const event = press(list, key, from)
      expect(to.focused).toBe(true)
      expect(event.preventDefault).toHaveBeenCalled()
      expect(event.stopPropagation).toHaveBeenCalled()
    }
    first!.hidden = last!.hidden = true
    b.focused = false
    press(group, 'ArrowDown', group)
    expect(b.focused).toBe(true)
  })

  it('leaves arrows to walking while it is closed, and other keys always', () => {
    const { made, group, list } = menu()
    made.entry('a', Sun, () => {})
    expect(press(group, 'ArrowDown', group).stopPropagation).not.toHaveBeenCalled()
    list.popped = true
    expect(press(list, 'w', list.button('a')).stopPropagation).not.toHaveBeenCalled()
    expect(list.button('a').focused).toBe(false)
  })
})

describe('panels in menus', () => {
  const panel = (title: string): Panel => ({ title, body: new TestElement('div') as unknown as HTMLElement, refresh() {} })

  it('mark the open panel on its entry and its group', () => {
    const [a, b] = [menu('A'), menu('B')]
    const panels = new Panels()
    panels.add(panel('eins'), a.made, Sun)
    panels.add(panel('zwei'), a.made, Sun)
    panels.add(panel('drei'), b.made, Sun)
    const marks = () => [
      ...[a, b].map((m) => m.group.classList.contains('marked')),
      ...[...a.list.all('button'), ...b.list.all('button')].map((e) => e.attributes.get('aria-expanded') === 'true'),
    ]
    expect(marks()).toEqual([false, false, false, false, false])
    a.list.button('eins').click()
    expect(marks()).toEqual([true, false, true, false, false])
    a.list.button('zwei').click()
    expect(marks()).toEqual([true, false, false, true, false])
    b.list.button('drei').click()
    expect(marks()).toEqual([false, true, false, false, true])
    expect(page.panel!.hidden).toBe(false)
    b.list.button('drei').click()
    expect(marks()).toEqual([false, false, false, false, false])
    expect(page.panel!.hidden).toBe(true)
  })
})
