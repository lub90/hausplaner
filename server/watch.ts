import { realpathSync, watch } from 'node:fs'

const QUIET_MS = 80
/** Inside .git only these matter: the push lock, new states and their names. */
const IN_GIT = /^\.git[\\/](config|logs[\\/]HEAD|refs[\\/]tags[\\/]stand[\\/].*)$/

/** Calls back once after a burst of changes. Returns a function that stops watching. */
export function watchProject(root: string, changed: () => void): () => void {
  let timer: NodeJS.Timeout | undefined
  // The long form of the path: with a short Windows name (BENUTZ~1) the native watcher aborts the process.
  const watcher = watch(realpathSync.native(root), { recursive: true }, (_, file) => {
    const name = String(file ?? '')
    if (/^\.git([\\/]|$)/.test(name) && !IN_GIT.test(name)) return
    clearTimeout(timer)
    timer = setTimeout(changed, QUIET_MS)
  })
  watcher.on('error', (error) => console.error(error.message))
  return () => {
    clearTimeout(timer)
    watcher.close()
  }
}
