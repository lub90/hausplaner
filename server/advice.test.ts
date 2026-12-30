import { execFile } from 'node:child_process'
import { rmSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect } from 'vitest'
import { house, it, type TestProject } from './testproject.ts'

const run = (kit: TestProject, file: string, ...args: string[]) =>
  new Promise<{ status: number; output: string }>((done) => {
    execFile(process.execPath, [join(import.meta.dirname, file), '--projekt', kit.root, ...args], (error, stdout, stderr) => done({ status: Number(error?.code ?? 0), output: stdout + stderr }))
  })
const advice = (kit: TestProject, ...args: string[]) => run(kit, 'advice-command.ts', ...args)

describe.concurrent('advice command', () => {
  it('names value and place, grouped by topic', async ({ kit }) => {
    const { status, output } = await advice(kit)
    expect(status).toBe(0)
    expect(output.split('\n').filter((l) => /^(Variante|Aufteilung|Tageslicht|Stauraum|Kostentreiber)/.test(l))).toEqual(['Variante a', 'Aufteilung', 'Tageslicht', 'Stauraum', 'Kostentreiber'])
    expect(output).toMatch(/^gemessen {4}Treppe treppe \[treppe\]: Steigung 18,8 cm/m)
    // The plot is used as well.
    expect(output).toMatch(/^gemessen {4}Haus: Das Gelände an den Hausecken unterscheidet sich um 0,00 m/m)
    expect(output).toContain('kein Ergebnis der Regelprüfung')
  })

  it('takes the variant that is asked for, else the active one', async ({ kit }) => {
    const wide = house('b')
    wide.geschosse[0]!.oeffnungen![0]!.breite = 2.7
    kit.addVariant('b')
    kit.write('varianten/b/haus.json', wide)
    expect((await advice(kit)).output).not.toContain('2,70 m breit')
    expect((await advice(kit, '--variante', 'b')).output).toContain('2,70 m breit')
    expect(await advice(kit, '--variante', 'x')).toEqual({ status: 1, output: expect.stringContaining('Die Variante „x“ gibt es nicht.') })
  })

  it('gives no advice on a broken file', async ({ kit }) => {
    kit.write('varianten/a/haus.json', '{')
    const { status, output } = await advice(kit)
    expect(status).toBe(1)
    expect(output).toContain('FEHLER')
    expect(output).not.toContain('gemessen')
  })

  it('still advises on a sound variant while another file is broken', async ({ kit }) => {
    kit.addVariant('b')
    kit.write('varianten/b/haus.json', '{')
    const { status, output } = await advice(kit)
    expect(status).toBe(1)
    expect(output).toMatch(/FEHLER[^]*varianten\/b\/haus\.json/)
    expect(output).toContain('gemessen')
  })

  it('says when there is no variant or no project', async ({ kit }) => {
    rmSync(join(kit.root, 'varianten/a'), { recursive: true })
    expect(await advice(kit)).toEqual({ status: 1, output: expect.stringContaining('Noch keine Variante vorhanden.') })
    const without = await new Promise((done) => execFile(process.execPath, [join(import.meta.dirname, 'advice-command.ts')], (error, _, stderr) => done([error?.code, stderr])))
    expect(without).toEqual([1, expect.stringMatching(/^Aufruf: npm run beraten/)])
  })

  it('explains its use', async ({ kit }) => {
    for (const wrong of [['--wort'], ['wort']]) expect(await advice(kit, ...wrong)).toEqual({ status: 1, output: expect.stringMatching(/^Aufruf: npm run beraten/) })
  })

  it('stays apart from the rule check', async ({ kit }) => {
    const { output } = await run(kit, 'check.ts')
    expect(output).toContain('Wohnfläche')
    expect(output).not.toMatch(/Faustwert|gemessen|Schrittmaß/)
  })
})
