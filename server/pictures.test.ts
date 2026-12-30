import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, symlinkSync } from 'node:fs'
import { createServer } from 'node:http'
import { dirname, join } from 'node:path'
import { createContext, runInContext } from 'node:vm'
import { describe, expect } from 'vitest'
import { FOUR_SIDES, isPublic, takePictures, whileServing, type Job } from './pictures.ts'
import { it, type TestProject } from './testproject.ts'

/** A page that runs the command's expressions for real. `light` gives the share of the calculated light at each look. */
function page({ light = ['1'], follow = (hash: string): { ansicht?: string; fehler?: string } => ({ ansicht: hash, fehler: '' }) } = {}) {
  const dataset: Record<string, string | undefined> = {}
  const classes = new Set<string>()
  const opened: string[] = []
  const views: string[] = []
  let [hash, frames] = ['', 0]
  const arrive = (next: string) => Object.assign(dataset, follow((hash = next)))
  Object.defineProperty(dataset, 'licht', { get: () => (light.length > 1 ? light.shift() : light[0]) })
  // Like a browser: the page notices a new address a little later.
  const context = createContext({
    URLSearchParams,
    document: { body: { dataset, classList: { add: (name: string) => classes.add(name) } } },
    location: { set hash(next: string) { setTimeout(() => arrive(next), 100) } },
    requestAnimationFrame: (next: () => void) => (frames++, setImmediate(next)),
  })
  return {
    opened,
    views,
    async open(url: string) {
      opened.push(url)
      arrive(new URL(url).hash)
    },
    evaluate: async <T>(expression: string) => (await runInContext(expression, context)) as T,
    async picture() {
      // What a picture shows: the place, the look without controls, and whether the eye had time to adapt.
      views.push(hash)
      const seen = `${hash} ${[...classes].join()} ${frames >= 30}`
      frames = 0
      return Buffer.from(seen)
    },
  }
}

const job = (kit: TestProject, said: string[], more: Partial<Job> = {}): Job => ({
  origin: 'http://127.0.0.1:1/', variant: 'mein haus', views: ['aussen=sued', 'bauteil=küche/1&blick=10'], folder: join(kit.base, 'neu', 'tief'), patience: 5, say: (line) => said.push(line), ...more,
})

describe('taking pictures', () => {
  it('takes every view from its own place into the folder', async ({ kit }) => {
    const [browser, said] = [page(), [] as string[]]
    const { folder, ...rest } = job(kit, said)
    await takePictures(browser, { ...rest, folder })
    expect(browser.opened).toEqual(['http://127.0.0.1:1/#aussen=sued&variante=mein+haus'])
    expect(readdirSync(folder!)).toEqual(['01-sued.png', '02-küche_1-10.png'])
    expect(readFileSync(join(folder!, '01-sued.png'), 'utf8')).toBe('#aussen=sued&variante=mein+haus bild true')
    expect(readFileSync(join(folder!, '02-küche_1-10.png'), 'utf8')).toBe('#bauteil=küche/1&blick=10&variante=mein+haus bild true')
    expect(said).toEqual([expect.stringContaining('01-sued.png  (aussen=sued)'), expect.stringContaining('02-küche_1-10.png'), 'Licht fertig berechnet.'])
  })

  it('shows the house from its four sides', () => expect(FOUR_SIDES.toSorted()).toEqual(['aussen=nord', 'aussen=ost', 'aussen=sued', 'aussen=west']))

  it('uses a new temporary folder without one, and asks to delete it', async ({ kit }) => {
    const said: string[] = []
    await takePictures(page(), job(kit, said, { folder: undefined }))
    const folder = dirname(said[1]!.split('  (')[0]!)
    try {
      expect(readdirSync(folder)).toHaveLength(2)
      expect(said[0]).toContain(`löschen: ${folder}`)
    } finally {
      rmSync(folder, { recursive: true })
    }
  })

  it('asks to delete the temporary folder also when a later view fails', async ({ kit }) => {
    const said: string[] = []
    const browser = page({ follow: (hash) => (hash.includes('bauteil') ? {} : { ansicht: hash, fehler: '' }) })
    await expect(takePictures(browser, job(kit, said, { folder: undefined, loading: 0.5 }))).rejects.toThrow('antwortet nicht (Ansicht)')
    const folder = said[0]!.split('löschen: ')[1]!
    try {
      expect(readdirSync(folder)).toEqual(['01-sued.png'])
    } finally {
      rmSync(folder, { recursive: true })
    }
  })

  it.for([
    [['0', '0.4', '1'], 5, 'Licht fertig'],
    [['0.42'], 0, 'erst zu 42 %'],
    [['0.2', '-1'], 5, 'ließ sich nicht berechnen'],
  ] as const)('waits for the light: %j', async ([light, patience, message], { kit }) => {
    const said: string[] = []
    await takePictures(page({ light: [...light] }), job(kit, said, { patience }))
    expect(said.at(-1)).toContain(message)
  })

  it('stops with the message of the page, without a picture of that view', async ({ kit }) => {
    const browser = page({ follow: (hash) => ({ ansicht: hash, fehler: hash.includes('bauteil') ? 'Diese Stelle gibt es nicht' : '' }) })
    await expect(takePictures(browser, job(kit, []))).rejects.toThrow('Die Seite meldet: Diese Stelle gibt es nicht')
    expect(browser.views).toHaveLength(1)
  })

  it('gives up when the page never reaches the view', async ({ kit }) => {
    const browser = page({ follow: () => ({}) })
    await expect(takePictures(browser, job(kit, [], { loading: 0.3 }))).rejects.toThrow('antwortet nicht (Ansicht)')
    expect(browser.views).toEqual([])
  })
})

describe('serving meanwhile', () => {
  it.for([false, true])('ends the server afterwards (work fails: %s)', async (fails) => {
    const server = createServer((_, response) => response.end('da'))
    let origin = ''
    const work = whileServing(server, async (address) => {
      origin = address
      expect(await (await fetch(origin)).text()).toBe('da')
      if (fails) throw new Error('kaputt')
    })
    await (fails ? expect(work).rejects.toThrow('kaputt') : work)
    expect(server.listening).toBe(false)
    await expect(fetch(origin)).rejects.toThrow()
  })
})

it('knows every worktree and full clone of the public repository, also through links', async ({ kit }) => {
  const [other, link, clone] = [join(kit.base, 'zweite'), join(kit.base, 'verweis'), join(kit.base, 'klon')]
  kit.write('datei', 'x')
  kit.run('add', 'datei')
  kit.run('commit', '-qm', 'x')
  execFileSync('git', ['-C', kit.root, 'worktree', 'add', '-q', '--detach', other])
  symlinkSync(other, link, 'junction')
  execFileSync('git', ['clone', '-q', kit.root, clone])
  const orphan = join(kit.base, 'eigene geschichte')
  execFileSync('git', ['clone', '-q', kit.root, orphan])
  execFileSync('git', ['-C', orphan, 'switch', '-q', '--orphan', 'neu'])
  for (const folder of [orphan, kit.root, join(kit.root, 'neu', 'tief'), other, join(other, 'neu'), join(link, 'neu'), join(clone, 'neu')]) {
    expect([folder, await isPublic(kit.root, folder), await isPublic(other, folder)]).toEqual([folder, true, true])
  }
  const elsewhere = join(kit.base, 'privat')
  mkdirSync(elsewhere)
  kit.initGit(elsewhere)
  // A project with a history of its own.
  execFileSync('git', ['-C', elsewhere, 'commit', '-q', '--allow-empty', '-m', 'privat'])
  expect(await isPublic(kit.root, elsewhere)).toBe(false)
  expect(await isPublic(kit.root, join(kit.base, 'frei', 'neu'))).toBe(false)
  // The git folder alone tells it too, before the first commit.
  const fresh = join(kit.base, 'frisch')
  mkdirSync(join(fresh, 'tief'), { recursive: true })
  kit.initGit(fresh)
  expect(await isPublic(join(fresh, 'tief'), fresh)).toBe(true)
  // Without git only the folder itself counts.
  expect([await isPublic(join(kit.base), join(kit.base, 'x')), existsSync(join(kit.base, 'x'))]).toEqual([true, false])
})
