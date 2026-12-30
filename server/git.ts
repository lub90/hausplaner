import { execFile } from 'node:child_process'
import { texts } from './texts.ts'

/** Nothing here can push, set up a remote or rewrite history. */
const COMMANDS = [
  'add', 'cat-file', 'commit', 'diff', 'for-each-ref', 'log', 'ls-files', 'ls-tree', 'restore', 'rev-parse', 'status', 'tag', 'var',
] as const
export type GitCommand = (typeof COMMANDS)[number]

const MAX_OUTPUT = 16 * 1024 * 1024
const TIMEOUT_MS = 120_000

/** An error whose German message is meant for the user. */
export class UserError extends Error {}

export class GitError extends Error {
  readonly missing: boolean
  constructor(message: string, missing: boolean) {
    super(message)
    this.missing = missing
  }
}

export function environment() {
  // No lazy fetch: looking at a state must not reach the network.
  const env = { ...process.env, LC_ALL: 'C', GIT_TERMINAL_PROMPT: '0', GIT_LITERAL_PATHSPECS: '1', GIT_OPTIONAL_LOCKS: '0', GIT_NO_LAZY_FETCH: '1' }
  // Set when started from a hook; they would point to another repository.
  for (const name of ['GIT_DIR', 'GIT_WORK_TREE', 'GIT_INDEX_FILE', 'GIT_PREFIX', 'GIT_COMMON_DIR', 'GIT_OBJECT_DIRECTORY', 'GIT_NAMESPACE']) {
    delete (env as NodeJS.ProcessEnv)[name]
  }
  return env
}

/** Runs one git command in the folder. Paths are taken literally. */
export async function git(root: string, command: GitCommand, args: string[]): Promise<string> {
  if (!COMMANDS.includes(command)) throw new Error(texts.gitCommand(command))
  return new Promise((done, fail) => {
    // No fsmonitor, no signature checks: listing states must not start a program named in the project's git settings.
    // No ignoreStat: `add` would tell git to overlook the files it has just saved.
    const settings = ['i18n.logOutputEncoding=UTF-8', 'core.quotepath=false', 'core.fsmonitor=false', 'log.showSignature=false', 'core.ignoreStat=false']
    const all = ['-C', root, ...settings.flatMap((s) => ['-c', s]), command, ...args]
    const options = { windowsHide: true, maxBuffer: MAX_OUTPUT, timeout: TIMEOUT_MS, env: environment() }
    execFile('git', all, options, (error, stdout, stderr) => {
      if (!error) return done(stdout)
      fail(new GitError(stderr.trim() || error.message, error.code === 'ENOENT'))
    })
  })
}
