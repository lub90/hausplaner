import { execFile } from 'node:child_process'
import { texts } from './texts.ts'

/** Nothing here can push, set up a remote or rewrite history. */
const COMMANDS = [
  'add', 'cat-file', 'check-ref-format', 'commit', 'diff', 'for-each-ref', 'log', 'ls-files', 'ls-tree', 'restore', 'rev-parse', 'show', 'status', 'tag', 'var',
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

function environment() {
  const env = { ...process.env, LC_ALL: 'C', GIT_TERMINAL_PROMPT: '0', GIT_LITERAL_PATHSPECS: '1', GIT_OPTIONAL_LOCKS: '0' }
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
    // No fsmonitor and no check of signatures: listing states must not start a program named in the project's git settings.
    const all = ['-C', root, '-c', 'i18n.logOutputEncoding=UTF-8', '-c', 'core.quotepath=false', '-c', 'core.fsmonitor=false', '-c', 'log.showSignature=false', command, ...args]
    const options = { windowsHide: true, maxBuffer: MAX_OUTPUT, timeout: TIMEOUT_MS, env: environment() }
    execFile('git', all, options, (error, stdout, stderr) => {
      if (!error) return done(stdout)
      fail(new GitError(stderr.trim() || error.message, error.code === 'ENOENT'))
    })
  })
}
