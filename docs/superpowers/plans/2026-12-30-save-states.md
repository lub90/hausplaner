# Save, name and restore states: plan

**Spec:** `docs/superpowers/specs/2026-12-30-save-states-design.md`. Executed inline, test-first.

## Review focus

- Variant folder with spaces, umlauts or glob characters: only that folder is committed.
- Project inside another repository: nothing is written there.
- Staged foreign changes survive save and restore.
- Repository without any commit: saving works, the list is empty.
- git without a user name: clear message, no half-finished restore.

## Task 1: git states (`server/states.ts`, `server/git.ts`, test `server/states.test.ts`) [security-critical: trust boundary] (point A)

- `git(root, command, args): Promise<string>` with a fixed list of commands
- `class States { constructor(store: ProjectStore); list(variant): Promise<{ states: SavedState[]; unsaved: boolean }>;
  house(variant, commit): Promise<House>; save(variant, name?): Promise<SaveResult>; restore(variant, commit): Promise<RestoreResult>;
  find(variant, nameOrCommit): Promise<string> }`

## Task 2: HTTP (`server/http.ts`) [security-critical: trust boundary] (point A)

- GET `/api/staende?variante=`, GET `/api/haus?variante=&stand=`, POST `/api/staende/speichern`, POST `/api/staende/wiederherstellen`

## Task 3: command line (`server/state-command.ts`, `npm run stand`)

## Task 4: page (`web/api.ts`, `web/panels.ts`, `web/states.ts`)

## Task 5: documents (threat model, architecture, instructions for Claude, README)
