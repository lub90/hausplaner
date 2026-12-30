# Save, name and restore states: design

Issue #4. Decided under the owner's diy mandate of 2026-12-30.

## Intent

A design is changed by talking, so earlier versions must be easy to keep, look at and bring back, without
knowing git and without losing anything.

- Goals: save, name, list, view and restore states of one variant, in the page and on the command line.
- Non-goals: comparing states (#5), deleting or renaming states, pushing.
- Anti-goals: history rewritten, foreign changes swept into a commit, a commit in the wrong repository.

## Approaches

1. **git command line from the server (picked).** Already required, `git show` reads old states without touching
   the folder, hooks and settings of the project stay in force.
2. A git library (isomorphic-git, simple-git): the first ignores hooks and parts of the configuration, the second
   only wraps the same command line.
3. Copies in a folder of the project: simple, but contradicts `docs/architektur.md` and clutters the project.

## Behaviour

- **State:** a commit that touched the variant's folder. **Name:** annotated tag `stand/<name>`; its message holds the
  variant, so the name shows up only there. A tag set by hand without that line counts for every variant.
- **Save:** commits exactly the variant's folder, other staged or changed files stay as they are. An invalid
  `haus.json` is refused. Nothing changed: no commit; a given name goes to the latest state of the variant.
- **Names:** letters, digits, `.`, `_`, `-`; spaces become `-`; at most 60 characters; unique in the project, ignoring
  case, because Windows file names do.
- **View:** the page draws the old house on today's plot and says so. The working folder does not change.
- **Restore:** unsaved changes of the variant are committed first as a backup, then the old files become a new commit.
  Files ignored by git that the old state would overwrite stop the restore, and so does a file git was told to overlook
  (`assume-unchanged`, `skip-worktree`); such a file also stops saving and counts as unsaved (#24). An old state that is no longer valid
  is refused.
- **No own repository** (none, or the project is only a subfolder of another one): clear message, nothing is written.
- Command line: `npm run stand -- --projekt <folder> liste|speichern|wiederherstellen [--variante] [--name] [--stand]`.

## Safety

- Writing requests are POST with `Content-Type: application/json`, an `Origin` that equals this server, and at most
  64 KB. Everything else is refused before the body is read.
- Only known variants, only full commit hashes; paths are passed literally, after `--`.
- git runs only for a fixed list of subcommands; `push`, `remote` and `fetch` are not among them.
- Accepted by the owner: other programs on this computer can also write through the server.

## Left to the builder

Texts, look of the panel, limits of the list (200 states).
