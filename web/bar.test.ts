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
const shapes = (e: TestElement) => e.all('svg')[0]!.children.map((c) => [(c as TestElement).tagName, Object.fromEntries((c as TestElement).attributes)])
/** What the package says an icon consists of. */
const drawn = (icon: typeof Sun) => icon.map(([tag, attributes]) => [tag, Object.fromEntries(Object.entries(attributes).map(([k, v]) => [k, String(v)]))])

describe('menu', () => {
  it('has an icon and a text on group and entry', () => {
    const { made, group, list } = menu('A')
    made.entry('Licht', Sun, () => {})
    expect(group.textContent).toBe('A')
    expect(shapes(group)).toEqual(drawn(House))
    expect(shapes(list.button('Licht'))).toEqual(drawn(Sun))
  })

  it('draws icons as pictures that screen readers skip', () => {
    const [svg] = menu().group.all('svg') as [TestElement]
    for (const part of [svg, ...(svg.children as TestElement[])]) expect(part.namespace).toBe('http://www.w3.org/2000/svg')
    expect(svg.attributes.get('viewBox')).toBe('0 0 24 24')
    expect(svg.attributes.get('aria-hidden')).toBe('true')
  })

  it('opens the list of its own group', () => {
    const [a, b] = [menu('A'), menu('B')]
    expect(a.list.attributes.get('popover')).toBe('auto')
    expect(a.group.attributes.get('popovertarget')).toBe((a.list as any).id)
    expect((a.list as any).id).not.toBe((b.list as any).id)
  })

  it('closes when told to, as after choosing a variant', () => {
    const { made, list } = menu()
    list.popped = true
    made.close()
    expect(list.popped).toBe(false)
  })

  it('closes on choosing an entry, before the entry acts', () => {
    const { made, list } = menu()
    const seen: boolean[] = []
    made.entry('Licht', Sun, () => seen.push(list.popped))
    list.popped = true
    list.button('Licht').click()
    expect(seen).toEqual([false])
  })

  describe('list of choices', () => {
    const withChoices = () => {
      const m = menu()
      const choices = new TestElement('select')
      m.made.field('Variante', House, choices as unknown as HTMLElement)
      m.made.entry('a', Sun, () => {})
      return { ...m, choices }
    }

    it('has an icon and a text', () => {
      const { list, choices } = withChoices()
      const [label] = list.all('label') as [TestElement]
      expect(label.textContent).toBe('Variante')
      expect(shapes(label)).toEqual(drawn(House))
      expect(label.all('select')).toEqual([choices])
    })

    it('keeps its arrow keys', () => {
      const { list, choices } = withChoices()
      list.popped = true
      expect(press(list, 'ArrowDown', choices).preventDefault).not.toHaveBeenCalled()
      expect(list.button('a').focused).toBe(false)
    })
  })

  it('changes text and icon of an entry', () => {
    const { made, list } = menu()
    const entry = made.entry('Licht', Sun, () => {})
    entry.show('3D-Ansicht', Box)
    expect(list.all('button')).toHaveLength(1)
    expect(shapes(list.button('3D-Ansicht'))).toEqual(drawn(Box))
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

  it('marks its group for an open panel, not for an entry that is switched on', () => {
    const { made, group } = menu()
    const [lines, panel] = [made.entry('Linien', Sun, () => {}), made.entry('Licht', Sun, () => {})]
    lines.press(true)
    expect(group.classList.contains('marked')).toBe(false)
    panel.expand(true)
    expect(group.classList.contains('marked')).toBe(true)
    panel.expand(false)
    expect(group.classList.contains('marked')).toBe(false)
  })

  it('marks its group for a tool that is in use', () => {
    const { made, group, list } = menu()
    const tool = made.entry('Messen', Sun, () => {})
    tool.press(true, true)
    expect(list.button('Messen').attributes.get('aria-pressed')).toBe('true')
    expect(group.classList.contains('marked')).toBe(true)
    tool.press(false, true)
    expect(group.classList.contains('marked')).toBe(false)
  })

  it.each([['group', true, 1], ['entry', true, 1], ['group', false, 0]])('keeps Escape on its %s to itself only while it is open: %s', (on, open, times) => {
    const { made, group, list } = menu()
    made.entry('a', Sun, () => {})
    list.popped = open
    const event = on === 'group' ? press(group, 'Escape', group) : press(list, 'Escape', list.button('a'))
    expect(event.stopPropagation).toHaveBeenCalledTimes(times)
    // Else the browser would not close the list.
    expect(event.preventDefault).not.toHaveBeenCalled()
  })

  describe('arrow keys', () => {
    const three = () => {
      const m = menu()
      const entries = ['a', 'b', 'c'].map((name) => m.made.entry(name, Sun, () => {}))
      m.list.popped = true
      return { ...m, entries, buttons: m.list.all('button') }
    }
    const [group, a, b, c] = [-1, 0, 1, 2]

    it.each([
      ['ArrowDown', a, b], ['ArrowUp', c, b], ['ArrowDown', c, a], ['ArrowUp', a, c], ['ArrowDown', group, a], ['ArrowUp', group, c],
    ])('%s from %i to %i, without walking', (key, from, to) => {
      const m = three()
      const event = press(from < 0 ? m.group : m.list, key, from < 0 ? m.group : m.buttons[from]!)
      expect(m.buttons.map((x) => x.focused)).toEqual([0, 1, 2].map((i) => i === to))
      expect(event.preventDefault).toHaveBeenCalled()
      expect(event.stopPropagation).toHaveBeenCalled()
    })

    it('pass hidden entries', () => {
      const m = three()
      m.entries[1]!.hidden = true
      press(m.list, 'ArrowDown', m.buttons[0]!)
      expect(m.buttons.map((x) => x.focused)).toEqual([false, false, true])
    })

    it('do nothing when every entry is hidden', () => {
      const m = three()
      for (const entry of m.entries) entry.hidden = true
      press(m.group, 'ArrowDown', m.group)
      expect(m.buttons.some((x) => x.focused)).toBe(false)
    })
  })

  it.each([['arrows while it is closed', 'ArrowDown', false], ['other keys while it is open', 'w', true]])('leaves %s to walking', (_, key, open) => {
    const { made, group, list } = menu()
    made.entry('a', Sun, () => {})
    list.popped = open
    const event = press(group, key, group)
    expect(event.preventDefault).not.toHaveBeenCalled()
    expect(event.stopPropagation).not.toHaveBeenCalled()
    expect(list.button('a').focused).toBe(false)
  })
})

describe('panels in menus', () => {
  it('say from the start that they are closed, and what they open', () => {
    const { made, list } = menu()
    new Panels().add(panel('eins'), made, Sun)
    const { attributes } = list.button('eins')
    expect([attributes.get('aria-expanded'), attributes.get('aria-controls')]).toEqual(['false', 'panel'])
  })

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
