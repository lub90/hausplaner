import { expect, it } from 'vitest'
import { joinNames, splitNames } from './names.ts'

it('reads names separated by commas', () => expect(splitNames(' architekt, statiker,, ')).toEqual(['architekt', 'statiker']))
it('takes a semicolon as separator when there is one', () => expect(splitNames('Müller, Bauamt; statiker')).toEqual(['Müller, Bauamt', 'statiker']))
it.each([[[]], [['a']], [['a', 'b']], [['Müller, Bauamt']], [['a', 'Müller, Bauamt', 'c']]])('shows %j so that it reads back equal', (names: string[]) => {
  expect(splitNames(joinNames(names))).toEqual(names)
})
it('uses commas where that is enough', () => expect(joinNames(['a', 'b'])).toBe('a, b'))
