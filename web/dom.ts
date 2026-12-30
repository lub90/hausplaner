type Child = Node | string | null | undefined | false

/** Creates an element. Text always stays text. */
export function el<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  properties: Partial<Omit<HTMLElementTagNameMap[K], 'style'>> = {},
  ...children: Child[]
): HTMLElementTagNameMap[K] {
  const element = document.createElement(tag)
  Object.assign(element, properties)
  element.append(...children.filter((c): c is Node | string => c !== null && c !== undefined && c !== false))
  return element
}

export const button = (text: string, onclick: () => unknown, properties: Partial<HTMLButtonElement> = {}) =>
  el('button', { type: 'button', textContent: text, onclick, ...properties })

export const byId = <T extends HTMLElement>(id: string) => document.getElementById(id) as T
