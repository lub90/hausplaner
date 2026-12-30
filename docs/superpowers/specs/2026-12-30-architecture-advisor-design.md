# Architecture advisor (#23)

Issue: Architecture advisor: brainstorm ideas with Claude Code. Design calls below were made in a diy run.

## Goal

The owner talks about ideas in plain words. Claude Code answers like an architect who knows the design, the rules and the
look of the house, and keeps facts and taste apart. No chat in the program.

## Parts

- `docs/architekt-mit-claude.md`: the guide. What to read first, how to answer, what never to claim.
- `npm run bild`: takes pictures of the 3D view, so the advisor sees the house without asking for screenshots.
- A viewpoint in the address of the page (`#bauteil=wohnen&blick=180`), used by the command and handy as a link.

## Viewpoint (`kern/viewpoint.ts`)

| Entry | Meaning |
|---|---|
| `aussen` | whole house seen from `nord`, `nordost`, `ost`, `suedost`, `sued`, `suedwest`, `west`, `nordwest` |
| `bauteil` | id of a room or part. A room is seen from the corner that shows most of it |
| `geschoss` + `punkt` | place in the house, in house coordinates |
| `punkt` | place on the plot |
| `blick` | compass direction 0 to 360, 0 is north |
| `neigung` | -85 to 85 degrees, up is positive |
| `variante` | variant to show |

Exactly one place. Unknown entries and values out of range are refused with a message, never guessed. The page applies the
viewpoint when it opens and when the address changes (`web/address.ts`); afterwards one walks on as usual.

## Pictures (`server/picture-command.ts`, `server/pictures.ts`, `server/browser.ts`)

- `npm run bild -- --projekt <folder> [--variante <folder>] [--ansicht "<viewpoint>"]... [--ordner <folder>] [--warten <seconds>]`.
  Without `--ansicht`: the house from its four sides. All viewpoints are checked before a browser starts.
- Runs the normal server on a free port and an installed Edge, Chrome or Chromium without a window, steered through a pipe.
  No new package, no open debugging port, a profile of its own that is deleted afterwards, no connection except to 127.0.0.1.
- Waits for the calculated light, at most 60 seconds, and says how far it got. The light stays for all pictures of a run.
- Pictures go to a new temporary folder or to `--ordner`; a folder inside this repository, also another
  worktree or full clone of it, is refused, because it is public. The command asks to delete a temporary folder.
- Real browsers are tested on request only (`server/browser.e2e.test.ts`, `HAUSPLANER_E2E=1`).

## Approaches considered

- Pictures by the program itself (chosen): works in every Claude Code, whatever browser tools it has.
- Claude's own browser tools: nothing to build but the viewpoint, but not there in every session. The viewpoint works for them too.
- A browser package such as Playwright: less code, but a large dependency that downloads its own browser.

## Tried on a copy of the example

Idea "higher knee wall" (1.0 to 1.6 m) as a new variant, following the guide: the ridge rule, already broken by 0.254 m, is then broken
by 0.854 m; the eaves rule stays unclear because point 001 is open; the number of full storeys stays unclear because a value
is missing; the living area grows from 164.92 to 174.47 m². The pictures show the higher wall and the roomier attic. From the
south-west a tree hides much of the house, so the guide says to take another side then.

## Not included

A chat in the page (#14), views from above, pictures of old states, choosing date and sky for pictures.
