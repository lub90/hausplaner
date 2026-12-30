import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { expect, it } from 'vitest'

// Text from project files must never become markup or code (docs/threat-model/README.md).
it.each(readdirSync(import.meta.dirname).filter((name) => /(?<!\.test)\.ts$/.test(name)))('%s puts no text into the page as markup', (name) => {
  const code = readFileSync(join(import.meta.dirname, name), 'utf8')
  expect(code).not.toMatch(/innerHTML|outerHTML|insertAdjacentHTML|setHTMLUnsafe|document\.write|createContextualFragment|srcdoc|\beval\(|new Function/)
})
