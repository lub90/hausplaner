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
const HASH = /^([0-9a-f]{40}|[0-9a-f]{64})$/

/** The name as it is used in the tag; spaces become hyphens. */
function tagName(name: string): string {
  const result = name.trim().replaceAll(' ', '-')
  const valid = /^[\p{L}\p{N}_][\p{L}\p{N}._-]*$/u.test(result) && result.length <= MAX_NAME && !/\.\.|\.$|\.lock$/i.test(result)
  if (!valid) throw new UserError(texts.stateName(MAX_NAME))
  return result.normalize('NFC')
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
    const [status, hasCommits] = await Promise.all([
      this.#git('status', ['--porcelain', '--untracked-files=all', '--', path]),
      this.#hasCommits(),
    ])
    const unsaved = status !== ''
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

  /** The commit of a state given by name or by the beginning of its hash. */
  async find(variant: string, wanted: string): Promise<string> {
    const { states } = await this.list(variant)
    const name = wanted.trim().replaceAll(' ', '-').toLowerCase()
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
    if (Number(size) > MAX_BYTES) throw new UserError(texts.tooLarge)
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
      await this.#mustKnowUser()
      const created = await this.#commit(path, texts.saveMessage(variant, tag))
      const commit = created ?? (await this.#git('log', ['-1', '--format=%H', '--', path])).trim()
      if (tag) await this.#git('tag', ['-a', '-m', `Stand ${tag}`, '-m', `Variante: ${variant}`, `${PREFIX}${tag}`, commit])
      return { created: created !== null, commit, name: tag }
    })
  }

  restore(variant: string, commit: string): Promise<RestoreResult> {
    return this.#next(async () => {
      const path = await this.#open(variant)
      await this.house(variant, commit)
      await this.#mustNotOverwriteIgnored(path, commit)
      await this.#mustKnowUser()
      const { states } = await this.list(variant)
      const state = states.find((s) => s.commit === commit)
      const backup = await this.#commit(path, texts.backupMessage(variant))
      const trees = lines(await this.#git('rev-parse', [`HEAD:${path}`, `${commit}:${path}`]))
      if (trees[0] === trees[1]) return { changed: false, backup }
      await this.#replace(path, commit)
      try {
        await this.#commit(path, texts.restoreMessage(variant, state?.names[0] ?? commit.slice(0, 8)))
      } catch (error) {
        await this.#replace(path, 'HEAD')
        throw error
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

  async #tags(): Promise<{ name: string; commit: string; message: string }[]> {
    const format = '--format=%(refname:strip=2)%1f%(*objectname)%1f%(objectname)%1f%(contents)%00'
    const text = await this.#git('for-each-ref', [format, `refs/tags/${PREFIX}`])
    return entries(text).flatMap((entry) => {
      const [ref, target, own, ...message] = entry.replace(/^\n/, '').split(FIELD)
      return ref && own ? [{ name: ref.slice(PREFIX.length), commit: target || own, message: message.join(FIELD) }] : []
    })
  }

  /** Names by commit. A tag set by hand marks the state the variant had at that time. */
  async #names(variant: string, path: string): Promise<Map<string, string[]>> {
    const names = new Map<string, string[]>()
    for (const { name, commit, message } of await this.#tags()) {
      const owner = /^Variante: (.*)$/m.exec(message)?.[1]
      if (owner !== undefined && owner !== variant) continue
      const at = (await this.#git('log', ['-1', '--format=%H', commit, '--', path])).trim()
      if (at) names.set(at, [...(names.get(at) ?? []), name])
    }
    return names
  }

  async #mustBeFree(tag: string) {
    // Two names that differ only in case would be one file on Windows.
    const taken = (await this.#tags()).some((t) => t.name.toLowerCase() === tag.toLowerCase())
    if (taken) throw new UserError(texts.stateExists(tag))
  }

  async #mustKnowUser() {
    await git(this.#store.root, 'var', ['GIT_COMMITTER_IDENT']).catch(() => {
      throw new UserError(texts.noGitUser)
    })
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
    return (await this.#git('rev-parse', ['HEAD'])).trim()
  }

  #replace(path: string, commit: string) {
    return this.#git('restore', [`--source=${commit}`, '--staged', '--worktree', '--', path])
  }
}
