/** Names in one input field, separated by commas; by semicolons when a name holds a comma itself. */
export const joinNames = (names: readonly string[]): string =>
  names.some((name) => name.includes(',')) ? names.map((name) => `${name};`).join(' ') : names.join(', ')

export const splitNames = (text: string): string[] =>
  text
    .split(text.includes(';') ? ';' : ',')
    .map((name) => name.trim())
    .filter(Boolean)
