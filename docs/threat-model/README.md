# Threat model

Local tool: reads one confidential house project, shows it in the browser on the same computer and saves states of its
variants with git.

## Assets

- Project data: plot, neighbours, place (`standort`), designs, open points, conversations, raw files
- The project's history: saved states must neither get lost nor mix with other changes
- Files outside the project folder
- This public repository: must never contain real project data

## Attackers

- A foreign web page open in the user's browser
- Another device on the network
- A faulty or manipulated project file
- Mistakes: pushing a confidential project, committing real data here

## Trust boundaries

- Browser to server (HTTP on 127.0.0.1)
- Project files to server (validated on load; images checked again on every request)
- Server to git (path of the push hook; saving, listing, reading and restoring states)

## Security invariants

1. The server listens on 127.0.0.1 only.
2. Requests with a foreign Host header are refused; no CORS header is sent.
3. Only the POST addresses in `server/requests.ts` write. They demand an `Origin` equal to this server and a JSON body
   of at most 64 KB (1 MB for a point). Everything else is GET and changes nothing.
4. References in project files never lead outside the project, also through links.
5. Raw project files are not served, only known fields of validated files; of points and conversations also their text,
   and of the plot file also the lists of points that rules name.
   The one exception: JPEG, PNG and WebP images that the last valid `umgebung.json` names. They are requested by id, never by path, and are
   sent unchanged, including any metadata in them.
6. The program never pushes, sets up no remote and rewrites no history: `server/git.ts` runs a fixed list of commands.
7. Besides restoring a variant, the page changes only Markdown files of points that really lie in `punkte/`: links are refused.
8. A commit by the program holds only the files of one variant, and only in the project's own repository.

## Attack scenarios

Tests are in `server/server.test.ts` unless the table says otherwise.

| Scenario | Protection |
|---|---|
| DNS rebinding | Host check |
| Foreign page embeds, loads or subscribes to the model | CORP, nosniff, CSP `frame-ancestors`, no CORS, `Sec-Fetch-Site` check |
| Foreign page saves or restores through a form or script (CSRF) | `Origin` check, `Sec-Fetch-Site` check, JSON only, no CORS (`server/http-states.test.ts`) |
| Name, variant or state smuggles in git options or other paths | known variants only, full hashes only, checked names, literal paths after `--` (`server/states-*.test.ts`) |
| Restoring destroys unsaved work | backup commit first, status checked again right before replacing; files git ignores or was told to overlook (`assume-unchanged`, `skip-worktree`) stop the restore (`server/states-restore.test.ts`, `server/states-guards.test.ts`) |
| A comparison or view passes off a stale, invalid or different design as the chosen one | `current` marks whether a house equals its file (`server/server.test.ts`); old states are validated when read; an invalid side gives a message instead of a comparison; the note names the side on screen (page: no test) |
| Page or foreign request writes other files through the point editor | only loaded points or a new name made by the server; the folder must lie in the project, links are refused (`server/points.test.ts`) |
| Edit in the page overwrites a newer file | fingerprint of the file is compared, written aside and swapped (`server/points.test.ts`) |
| Editing a point damages parts of the file the page does not show | only changed fields are replaced in the text, comments and unknown fields stay (`kern/notes.test.ts`); files that are not UTF-8 are refused (`server/points.test.ts`) |
| Saving leaves a point file that cannot be read again | the new content is read back and compared before it is written (`kern/notes.test.ts`) |
| YAML head builds objects, expands aliases or blocks the server | text values only, no aliases, no special types, head of at most 64 KB, count limits (`kern/notes.test.ts`) |
| Saving sweeps in other changes, or commits into a repository around the project | commit of one folder only; own repository required (`server/states-save.test.ts`, `server/states-command.test.ts`) |
| A state is reported as saved but does not hold the house (ignored or overlooked file, link, repository inside the variant) | refused before saving (`server/states-guards.test.ts`) |
| Restoring stops halfway and leaves a mixture of old and new files | return to the backup commit, which the message names (`server/states-restore.test.ts`) |
| Saving during a merge hides conflicts, or on no branch gets lost | refused (`server/states-guards.test.ts`) |
| Git settings in a project folder start a program or reach the network | `core.fsmonitor`, `log.showSignature` and fetching missing objects (needs git 2.45 or newer) are switched off (`server/states-guards.test.ts`); filters run when states are listed or saved, hooks and a signing program (`commit.gpgSign`, `tag.gpgSign`) when they are saved: only open project folders from people you trust |
| Access from the network | binding to 127.0.0.1 |
| Path traversal to files outside the page | normalised path must stay in `dist/` |
| Project reference (also a model of a neighbour) leaves the folder | realpath check on loading, for images again on every request |
| Image route used to read other files | lookup by id among the named images, type recognised by content, regular files only |
| Image file carries script | no SVG, nosniff, CSP |
| Photo carries place and time of the shot | images only reach the local browser; `docs/projektformat.md` asks to remove people, number plates and metadata first (no technical check) |
| Small image with huge dimensions freezes the browser | limit for width and height, read from the header; a JPEG with unusual blocks before its size is refused |
| Broken or very large file | schema, last valid state, 5 MB limit (points and conversations 256 KB); images 10 MB, a bad image is reported and the rest is shown |
| Confidential project pushed by mistake | warning when git would run no `pre-push` hook (missing, or not executable outside Windows) |
| A rule reads anything but plot drawings, or reaches inherited properties | references only into `grundstueck.json`, own keys only, result must be a list of points (`kern/rules.test.ts`) |
| A missing value, open point or broken rule file passes as kept | the result is unclear, also while a point file cannot be read; broken files are reported (`kern/rules.test.ts`, `server/rules.test.ts`) |
| Unusual outlines or terrain make a rule pass wrongly | sides that cross or touch are refused, extra points on a wall do not count, a boundary that cuts into the house leaves no free depth, ground outside the height points or a house wholly below the ground makes the result unclear (`kern/validate.test.ts`, `kern/measures.test.ts`) |
| Missing or contradictory data gives a wrong floor or living area | unclear with a reason: top storey without a roof, rooms the storey above does not cover, storey without rooms, rooms or terraces that overlap or lie wrong; a note for parts without a room; share of terraces at most one half (`kern/living.test.ts`, `server/rules.test.ts`) |
| Missing or contradictory layers give a wrong shell height, or it is taken for the finished one | both heights are named separately; unknown with a reason: no build-up, no layer marked as shell, build-up thicker than the floor (`kern/floors.test.ts`, `server/rules.test.ts`) |
| A foreign page fetches a floor plan | same checks as for the model: Host, `Sec-Fetch-Site`, CORP (`server/http-states.test.ts`) |
| A floor plan ends up in this public repository | the server writes no file, `*.pdf` is ignored here, the plan says "Vertraulich" unless the project sets `vertraulich` to false, the page warns |
| A plan is off scale or shows another state than it says | exact scale or a message; the file asks viewers not to fit the page, the plan carries a scale bar and "100 %"; house read from the commit that is named; no plan while the file is invalid (`server/pdf.test.ts`, `server/http-states.test.ts`) |
| Very long names in a valid file exhaust the server's memory while a plan is drawn | text is cut to a fixed length before it is measured (`server/pdf.test.ts`) |
| Very many openings in a valid file block the server while a plan is drawn | the search for free places for texts is limited (`server/pdf.test.ts`) |
| A plan leaves out parts that lie far outside the storey, without saying so | a message instead of a plan (`server/pdf.test.ts`) |
| Text from project files forges or erases lines on the console | control characters and line breaks are replaced (`server/print.ts`, `server/rules.test.ts`) |
| Rules with long lines or large houses freeze the page | limited number of places per side (`kern/rules.test.ts`) |
| Valid file with an almost flat roof stops the area calculation, or a failing panel stops live updates | cutting lines stay within fixed limits (`kern/living.test.ts`); errors of a panel are caught (page: no test) |
| The state in `projekt.json` leads to a file outside `regelsaetze/` | only names of files found there (`server/rules.test.ts`) |
| Text from project files runs as code in the page | shown only as text, also in the 2D plan (`web/planview.test.ts`), or drawn on a canvas, only numbers reach the shader, CSP `script-src 'self'` (`web/safety.test.ts`, no browser test) |
| Valid file with extreme sizes freezes the view | limits for coordinates, sizes, number of storeys, openings, steps of each stair, layers, dormers, roof parts, landings, outbuildings with their walls, neighbour models and terrain steps and parts of the surroundings, in total for fences, images, corners and edges of terrain steps, parts of a neighbour model (`kern/validate.test.ts`, `kern/surroundings.test.ts`, `kern/steps.test.ts`, `kern/rooftop.test.ts`); stairs, terraces and floor build-ups are limited by the size of the file only, and many steps under many areas can still be slow |
| Valid file with an unusual combination of parts stops the view | references between parts are checked on loading; an error while drawing is shown as a message (no test) |
| Private data or machine details in older commits of a branch | local git hooks; check the whole branch history before pushing, not only the final diff |
| The project's place (`standort`) leaves the computer | sun and light are calculated in the page and its workers; CSP `connect-src 'self'` allows no other server, also for the workers (`server/server.test.ts`) |
| The exact place of a confidential project reaches the browser | rounded to one decimal before it is sent (`server/server.test.ts`) |
| Valid file with huge or very many surfaces exhausts memory or freezes the page while light is calculated | coarser grid above 300,000 measuring points, but at least four for each surface (`web/bake.test.ts`); at most 200 walls in a storey, because surfaces are cut at them in the page itself (`kern/validate.test.ts`), though close to 200 crossing walls can still block it for minutes: covered by `server/project-author`; trees and fences have no points of their own; rays are traced in background workers that end with the next change |
| Valid house with very many materials, rooms or pieces of furniture freezes checking, comparison or view | at most 200 materials, and in each storey 200 rooms and 500 pieces of furniture (`kern/materials.test.ts`); patterns are drawn only for surfaces that show them, in one fixed size whatever the measures say (`web/materials.test.ts`); textures are only named, `umgebung.json` limits their files |
| Valid house with very much furniture or very many walls freezes the 2D plan | distances of furniture are calculated once per storey, the search for free places for texts is limited, what lies outside the page is not drawn, names are cut (`web/drawing.test.ts`); at most 200 walls in a storey (`kern/validate.test.ts`), though close to 200 walls that cross or form a grid can still block the page for seconds or longer: covered by `server/project-author` |
| Valid file with very many surfaces freezes the page while measuring | surfaces are prepared only when measuring is used, once per scene; a limited number of places to snap to is checked for each move (no test); very large files can still block the page for seconds: covered by `server/project-author` |
| A wrong dimension in the 2D plan is trusted | tested formulas (`kern/dimensions.test.ts`); a number without room is counted and named, never left out silently (`web/drawing.test.ts`); no old plan stays on screen after an error (`web/planview.test.ts`) |
| A wrong or outdated distance measured in the 3D view is trusted | tested formulas (`kern/measuring.test.ts`); measured on the drawn surfaces, where hidden corners, ground that is cut away and marks of the program do not count (`web/surfaces.test.ts`); all measurements disappear when another scene is shown (`web/measuring.test.ts`) |
| A wrong light is taken for the real one | "Vorschau" or a percentage until it is finished, a message when it fails; a missing place or height is named, never assumed; an impossible date is not taken over (`web/light.test.ts`) |
| More data than needed reaches the browser | unknown fields are refused (house, surroundings) or dropped (project, plot); notes, rooms, materials and furniture of neighbour models and paths of images and models are removed from the model; a problem message names the affected file |

## Accepted risks

- `server/local-processes`: other programs and users on the same computer can read the model and use the
  writing requests while the server runs. No login, because such programs can usually read and change the files anyway.
- `server/project-author`: whoever can write project files can disturb the display or the server. The files
  come from the user or from Claude Code on their behalf.
- `server/point-write-race`: a program that changes a point file in the instant between the fingerprint
  check and the swap loses its change. Node has no portable way to compare and swap a file in one step.
- `server/project-git-config`: filters set up in a project's `.git` folder run with the user's rights when states are
  listed or saved, hooks and signing programs when they are saved. Only open project folders from people you trust.
