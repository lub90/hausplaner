import { existsSync } from 'node:fs'
import { readdir } from 'node:fs/promises'
import { resolve } from 'node:path'
import type { House } from '../kern/schema.ts'
import { parseHouse } from '../kern/validate.ts'
import { git, GitError, UserError, type GitCommand } from './git.ts'
import { MAX_BYTES, type ProjectStore } from './load.ts'
import { texts } from './texts.ts'

export interface SavedState {
  commit: string
  /** ISO date with time zone. */
  date: string
  message: string
  names: string[]
}

export interface SaveResult {
  /** False when nothing had changed since the last state. */
  created: boolean
  commit: string
  name: string | null
}

export interface RestoreResult {
  changed: boolean
  /** Commit that holds the changes that were not saved before. */
  backup: string | null
}

const MAX_STATES = 200
const MAX_NAME = 60
const PREFIX = 'stand/'
const FIELD = '\x1f'
const LOG_FORMAT = `--format=%H%x1f%cI%x1f%s`
/** Windows cannot create files with these names, whatever their ending. */
const DEVICES = /^(con|prn|aux|nul|conin\$|conout\$|com\d|lpt\d)(\.|$)/i
const HASH = /^([0-9a-f]{40}|[0-9a-f]{64})$/

const hyphenated = (name: string) => name.normalize('NFC').trim().replaceAll(' ', '-')

/** The name as it is used in the tag; spaces become hyphens. */
function tagName(name: string): string {
  const result = hyphenated(name)
  const valid = /^[\p{L}\p{N}_][\p{L}\p{N}._-]*$/u.test(result) && result.length <= MAX_NAME && !/\.\.|\.$|\.lock$/i.test(result) && !DEVICES.test(result)
  if (!valid) throw new UserError(texts.stateName(MAX_NAME))
  return result
}

const lines = (text: string) => text.split('\n').filter(Boolean)
const entries = (text: string) => text.split('\0').filter(Boolean)

/** Saved states of the project's variants: commits, named by tags `stand/<name>`. */
export class States {
  readonly #store: ProjectStore
  #queue: Promise<unknown> = Promise.resolve()

  constructor(store: ProjectStore) {
    this.#store = store
  }

  async list(variant: string): Promise<{ states: SavedState[]; unsaved: boolean }> {
    const path = await this.#open(variant)
    // git starts slowly on Windows, so independent questions run side by side.
    const [unsaved, hasCommits] = await Promise.all([this.#isUnsaved(path), this.#hasCommits()])
    if (!hasCommits) return { states: [], unsaved }
    const [log, names] = await Promise.all([
      this.#git('log', [`-${MAX_STATES}`, LOG_FORMAT, '--', path]),
      this.#names(variant, path),
    ])
    const states = this.#parseLog(log)
    const known = new Set(states.map((s) => s.commit))
    const others = [...names.keys()].filter((commit) => !known.has(commit))
    if (others.length) states.push(...this.#parseLog(await this.#git('log', ['--no-walk', LOG_FORMAT, ...others, '--'])))
    for (const state of states) state.names = names.get(state.commit) ?? []
    // Stable: commits of the same second keep the order of the history.
    states.sort((a, b) => Date.parse(b.date) - Date.parse(a.date))
    return { states, unsaved }
  }

  /** The saved state that equals the files of the variant right now; null when something is not saved. */
  async current(variant: string): Promise<SavedState | null> {
    const path = await this.#open(variant)
    if (!(await this.#hasCommits()) || (await this.#isUnsaved(path))) return null
    // An ignored haus.json counts as unchanged, but no state holds it.
    if (!(await this.#git('ls-tree', ['--name-only', 'HEAD', '--', `${path}/haus.json`]))) return null
    return this.#described(variant, path, 'HEAD')
  }

  /** The state at a commit; for `HEAD` the last one that changed the variant. */
  async state(variant: string, commit: string): Promise<SavedState> {
    if (!HASH.test(commit)) throw new UserError(texts.stateUnknown(commit))
    const found = await this.#described(variant, await this.#open(variant), commit)
    if (!found) throw new UserError(texts.stateUnknown(commit))
    return found
  }

  async #described(variant: string, path: string, commit: string): Promise<SavedState | null> {
    const [log, names] = await Promise.all([
      commit === 'HEAD' ? this.#git('log', ['-1', LOG_FORMAT, '--', path]) : this.#git('log', ['--no-walk', LOG_FORMAT, commit, '--']).catch(() => ''),
      this.#names(variant, path),
    ])
    const [state] = this.#parseLog(log)
    return state ? { ...state, names: names.get(state.commit) ?? [] } : null
  }

  /** The commit of a state given by name or by the beginning of its hash. */
  async find(variant: string, wanted: string): Promise<string> {
    const { states } = await this.list(variant)
    const name = hyphenated(wanted).toLowerCase()
    const found =
      states.find((s) => s.names.some((n) => n.toLowerCase() === name)) ??
      (/^[0-9a-f]{7,64}$/.test(name) ? states.find((s) => s.commit.startsWith(name)) : undefined)
    if (!found) throw new UserError(texts.stateUnknown(wanted))
    return found.commit
  }

  /** The house of an old state. The working folder stays as it is. */
  async house(variant: string, commit: string): Promise<House> {
    const path = await this.#open(variant)
    if (!HASH.test(commit)) throw new UserError(texts.stateUnknown(commit))
    await this.#git('cat-file', ['-e', `${commit}^{commit}`]).catch(() => {
      throw new UserError(texts.stateUnknown(commit))
    })
    const file = `${commit}:${path}/haus.json`
    const size = await this.#git('cat-file', ['-s', file]).catch(() => {
      throw new UserError(texts.stateWithoutVariant(variant))
    })
    if (Number(size) > MAX_BYTES) throw new UserError(texts.tooLarge(MAX_BYTES))
    const house = parseHouse(await this.#git('cat-file', ['blob', file]))
    if (!house.ok) throw new UserError(texts.stateInvalid(house.errors[0]!))
    return house.value
  }

  save(variant: string, name?: string): Promise<SaveResult> {
    return this.#next(async () => {
      const path = await this.#open(variant)
      const tag = name === undefined ? null : tagName(name)
      if (tag) await this.#mustBeFree(tag)
      const house = await this.#store.readHouse(variant)
      if (!house.ok) throw new UserError(texts.saveInvalid(house.errors[0]!))
      await this.#mustBeReady(path)
      const created = await this.#commit(path, texts.saveMessage(variant, tag))
      const commit = created ?? (await this.#git('log', ['-1', '--format=%H', '--', path])).trim()
      if (tag) {
        try {
          await this.#git('tag', ['-a', '-m', `Stand ${tag}`, '-m', `Variante: ${variant}`, `${PREFIX}${tag}`, commit])
        } catch (error) {
          throw new UserError(texts.savedWithoutName((error as Error).message))
        }
      }
      return { created: created !== null, commit, name: tag }
    })
  }

  restore(variant: string, commit: string): Promise<RestoreResult> {
    return this.#next(async () => {
      const path = await this.#open(variant)
      await this.house(variant, commit)
      await this.#mustBeReady(path)
      await this.#mustNotOverwriteIgnored(path, commit)
      const { states } = await this.list(variant)
      const state = states.find((s) => s.commit === commit)
      const backup = await this.#commit(path, texts.backupMessage(variant))
      const tree = (at: string) => git(this.#store.root, 'rev-parse', ['--verify', '--quiet', `${at}:${path}`]).catch(() => null)
      const [now, wanted] = await Promise.all([tree('HEAD'), tree(commit)])
      if (now === wanted) return { changed: false, backup }
      // Someone may have written since the backup; that would be lost.
      if (await this.#isUnsaved(path)) throw new UserError(texts.changedMeanwhile)
      try {
        await this.#replace(path, commit)
        await this.#commit(path, texts.restoreMessage(variant, state?.names[0] ?? commit.slice(0, 8)))
      } catch (error) {
        // Git may report an error although every file is back, so look at the result.
        await this.#replace(path, 'HEAD').catch(() => {})
        const undone = await this.#isUnsaved(path).then(
          (unsaved) => !unsaved,
          () => false,
        )
        throw new UserError(texts.restoreFailed((error as Error).message, undone, (backup ?? (await this.#head())).slice(0, 8)))
      }
      return { changed: true, backup }
    })
  }

  /** Writes run one after another. */
  #next<T>(task: () => Promise<T>): Promise<T> {
    const result = this.#queue.then(task)
    this.#queue = result.catch(() => {})
    return result
  }

  async #git(command: GitCommand, args: string[]): Promise<string> {
    try {
      return await git(this.#store.root, command, args)
    } catch (error) {
      if (error instanceof GitError) throw new UserError(error.missing ? texts.noGit : texts.gitFailed(error.message))
      throw error
    }
  }

  /** Path of the variant's folder in the project's own repository. */
  async #open(variant: string): Promise<string> {
    const path = await this.#store.folderOf(variant)
    if (path === null) throw new UserError(texts.unknownVariant(variant))
    let place: string
    try {
      place = await git(this.#store.root, 'rev-parse', ['--is-inside-work-tree', '--show-prefix'])
    } catch (error) {
      const { missing, message } = error as GitError
      if (missing) throw new UserError(texts.noGit)
      throw new UserError(/not a git repository/.test(message) ? texts.noRepository : texts.gitFailed(message))
    }
    // A prefix means that the project is only a folder in someone else's repository.
    if (place.trim() !== 'true') throw new UserError(texts.noRepository)
    return path
  }

  async #isUnsaved(path: string) {
    const [status, overlooked] = await Promise.all([
      this.#git('status', ['--porcelain', '--untracked-files=all', '--', path]),
      this.#overlooked(path),
    ])
    // Nobody can tell whether an overlooked file has changed.
    return status !== '' || overlooked !== null
  }

  /** A file git was told to overlook: neither `status` nor `add` sees its changes, but `restore` overwrites it. */
  async #overlooked(path: string): Promise<{ file: string; option: string } | null> {
    // A small letter means assume-unchanged, S skip-worktree.
    const found = entries(await this.#git('ls-files', ['-v', '-z', '--', path])).find((entry) => /^[a-zS] /.test(entry))
    return found ? { file: found.slice(2), option: /^s/i.test(found) ? '--no-skip-worktree' : '--no-assume-unchanged' } : null
  }

  async #head() {
    return (await this.#git('rev-parse', ['HEAD'])).trim()
  }

  #hasCommits(): Promise<boolean> {
    return git(this.#store.root, 'rev-parse', ['--verify', '--quiet', 'HEAD']).then(
      () => true,
      () => false,
    )
  }

  #parseLog(text: string): SavedState[] {
    return lines(text).map((line) => {
      const [commit, date, ...message] = line.split(FIELD)
      return { commit: commit!, date: date!, message: message.join(FIELD), names: [] }
    })
  }

  async #tags(): Promise<{ name: string; commit: string; owner: string | null }[]> {
    const format = '--format=%(refname:strip=2)%1f%(*objectname)%1f%(objectname)%1f%(contents)%00'
    const text = await this.#git('for-each-ref', [format, `refs/tags/${PREFIX}`])
    return entries(text).flatMap((entry) => {
      const [ref, target, own, message = ''] = entry.replace(/^\n/, '').split(FIELD)
      const owner = /^Variante: (.*)$/m.exec(message)?.[1] ?? null
      return ref && own ? [{ name: ref.slice(PREFIX.length), commit: target || own, owner }] : []
    })
  }

  /** Names by commit. A tag set by hand marks the state the variant had at that time. */
  async #names(variant: string, path: string): Promise<Map<string, string[]>> {
    const names = new Map<string, string[]>()
    const add = (at: string, name: string) => names.set(at, [...(names.get(at) ?? []), name])
    for (const { name, commit, owner } of await this.#tags()) {
      if (owner === variant) add(commit, name)
      if (owner !== null) continue
      const at = (await this.#git('log', ['-1', '--format=%H', commit, '--', path])).trim()
      if (at) add(at, name)
    }
    return names
  }

  async #mustBeFree(tag: string) {
    // Two names that differ only in case would be one file on Windows.
    const wanted = tag.toLowerCase()
    const taken = (await this.#tags()).find(({ name }) => name.toLowerCase() === wanted || name.toLowerCase().startsWith(`${wanted}/`))
    if (taken) throw new UserError(texts.stateExists(taken.name, taken.owner))
  }

  /** Refuses before anything is touched when git could not commit exactly this folder. */
  async #mustBeReady(path: string) {
    const { root } = this.#store
    const merges = ['MERGE_HEAD', 'CHERRY_PICK_HEAD', 'REVERT_HEAD']
    const user = git(root, 'var', ['GIT_COMMITTER_IDENT']).catch(() => null)
    const branch = git(root, 'rev-parse', ['--symbolic-full-name', 'HEAD']).catch(() => '')
    const [index, ignored, places, inside, overlooked] = await Promise.all([
      this.#git('ls-files', ['-s', '-z']),
      this.#git('ls-files', ['-o', '-i', '--exclude-standard', '-z', '--', path]),
      this.#git('rev-parse', merges.flatMap((name) => ['--git-path', name])),
      readdir(resolve(root, path), { recursive: true, withFileTypes: true }),
      this.#overlooked(path),
    ])
    if ((await user) === null) throw new UserError(texts.noGitUser)
    if ((await branch).trim() === 'HEAD') throw new UserError(texts.noBranch)
    const files = entries(index).map((entry) => {
      const [, stage, file] = /^\d+ \S+ (\d)\t([^]*)$/.exec(entry)!
      return { file: file!, conflict: stage !== '0' }
    })
    if (files.some((f) => f.conflict) || lines(places).some((place) => existsSync(resolve(root, place)))) {
      throw new UserError(texts.mergeOpen)
    }
    if (inside.some((entry) => entry.name.toLowerCase() === '.git')) throw new UserError(texts.nestedRepository)
    if (inside.some((entry) => entry.isSymbolicLink())) throw new UserError(texts.linkInside)
    if (overlooked) throw new UserError(texts.overlooked(overlooked.file, overlooked.option))
    const house = `${path}/haus.json`
    if (entries(ignored).includes(house)) throw new UserError(texts.houseIgnored)
    // Windows and macOS see one folder where git sees two.
    const spelling = files.find(({ file }) => file.toLowerCase() === house.toLowerCase() && file !== house)
    if (spelling && process.platform !== 'linux') throw new UserError(texts.otherSpelling(spelling.file))
  }

  async #mustNotOverwriteIgnored(path: string, commit: string) {
    const ignored = entries(await this.#git('ls-files', ['-o', '-i', '--exclude-standard', '-z', '--', path]))
    if (!ignored.length) return
    const files = entries(await this.#git('ls-tree', ['-r', '-z', '--name-only', commit, '--', `${path}/`]))
    const clash = ignored.find((a) =>
      files.some((b) => {
        const [x, y] = [a.toLowerCase(), b.toLowerCase()]
        return x === y || x.startsWith(`${y}/`) || y.startsWith(`${x}/`)
      }),
    )
    if (clash) throw new UserError(texts.ignoredInTheWay(clash))
  }

  /** Commits the folder and nothing else. Null when there is nothing to commit. */
  async #commit(path: string, message: string): Promise<string | null> {
    await this.#git('add', ['-A', '--', path])
    const changed = (await this.#hasCommits())
      ? await this.#git('diff', ['--cached', '--name-only', '--', path])
      : await this.#git('ls-files', ['--', path])
    if (!changed) return null
    await this.#git('commit', ['--quiet', '--only', '-m', message, '--', path])
    return this.#head()
  }

  #replace(path: string, commit: string) {
    return this.#git('restore', [`--source=${commit}`, '--staged', '--worktree', '--', path])
  }
}
