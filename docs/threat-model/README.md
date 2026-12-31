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
- `npm run bild` to a browser it starts itself (pipe), and to the folder for the pictures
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
| Text of a note runs as code in the 3D view, or a note hangs on the wrong element | icons carry no text, the card shows it only as text (`web/notecard.test.ts`); spots are three limited numbers, checked like every point (`kern/notes.test.ts`, `server/points.test.ts`); elements are found by the id they were drawn with, never one of a neighbour's model (`web/aim.test.ts`); pinning ends when an old state is shown or the chosen design could not be drawn (`web/modes.test.ts`) |
| A note gets lost because its element is deleted, or a text because saving fails | the point stays in the list, which says so (`web/points.test.ts`), and `npm run pruefen` names it (`kern/notes.test.ts`); the card keeps the text until it is saved or dropped, and cannot be closed or changed while it is being saved (`web/notecard.test.ts`) |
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
| Photo carries place and time of the shot, or shows people | the files only reach the local browser; pictures by `npm run bild` show the photos without their metadata, and Claude Code sends them to its provider when it looks at them (README and guide say so); `docs/projektformat.md` asks to remove people, number plates and metadata first (no technical check) |
| Small image with huge dimensions freezes the browser | limit for width and height, read from the header; a JPEG with unusual blocks before its size is refused |
| Broken or very large file | schema, last valid state, 5 MB limit (points and conversations 256 KB); images 10 MB, a bad image is reported and the rest is shown |
| Confidential project pushed by mistake | warning when git would run no `pre-push` hook (missing, or not executable outside Windows) |
| A rule reads anything but plot drawings, or reaches inherited properties | references only into `grundstueck.json`, own keys only, result must be a list of points (`kern/rules.test.ts`) |
| A missing value, open point or broken rule file passes as kept | the result is unclear, also while a point file cannot be read; broken files are reported (`kern/rules.test.ts`, `server/rules.test.ts`) |
| Unusual outlines or terrain make a rule pass wrongly | sides that cross or touch are refused, extra points on a wall do not count, a boundary that cuts into the house leaves no free depth, ground outside the height points or a house wholly below the ground makes the result unclear (`kern/validate.test.ts`, `kern/measures.test.ts`) |
| Missing or contradictory data gives a wrong floor or living area | unclear with a reason: top storey without a roof, rooms the storey above does not cover, storey without rooms, rooms or terraces that overlap or lie wrong; a note for parts without a room; share of terraces at most one half (`kern/living.test.ts`, `server/rules.test.ts`) |
| Missing or contradictory layers give a wrong shell height, or it is taken for the finished one | both heights are named separately; unknown with a reason: no build-up, no layer marked as shell, build-up thicker than the floor (`kern/floors.test.ts`, `server/rules.test.ts`) |
| A rule of thumb is taken for building law, or a missing value for a good one | advice has its own panel and command, names its limits as rules of thumb and never says permitted or sound; what the model lacks is named as open, also a storey without rooms or with rooms that overlap (`kern/advice.test.ts`, `server/advice.test.ts`; panel: no test) |
| A foreign page links to the local page with a viewpoint of its choice | it only moves the view: fixed entries with limits, shown as text, nothing is written or sent (`kern/viewpoint.test.ts`, `web/address.test.ts`) |
| Another program joins in while `npm run bild` steers the browser, or its stored data or the server is left behind | pipe instead of a debugging port; own profile, removed afterwards, also when the start fails (`server/browser.test.ts`) or the command is interrupted or its window closed (no test); the server ends in every case (`server/pictures.test.ts`, `server/picture.test.ts`). A profile can stay when the ending browser still holds files; the command then names it (no test), but not when it is killed, and not reliably when its window is closed |
| The browser of `npm run bild` contacts other servers | all names and addresses but 127.0.0.1 lead nowhere, no proxy, no background requests (arguments: `server/browser.test.ts`; effect: `server/browser.e2e.test.ts`, on request), CSP of the page |
| Pictures of a real project end up in this public repository | the command refuses a folder inside the program or another worktree or full clone of its repository, also through links (`server/picture.test.ts`, `server/pictures.test.ts`); else a temporary folder. A shallow clone is not recognised. When git cannot be asked, only the program's own folder is recognised |
| Pictures of a real project stay on the disk unnoticed | the command names the temporary folder and asks to delete it before the first picture (`server/pictures.test.ts`); the guide tells Claude to do so after the conversation (no technical check) |
| Text in project files makes Claude Code run commands or follow foreign instructions | the guides treat project text as content only and keep special characters from it out of commands (no technical check); Claude Code asks before it runs commands unless the user switched that off |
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
| Valid file with huge or very many surfaces exhausts memory or freezes the page while light is calculated | coarser grid above 300,000 measuring points for the light (`web/bake.test.ts`) and above 2,000,000 for the corner shadows (`web/corners.test.ts`), but at least four for each surface; corner shadows are calculated once for each state of the house, in small parts (`web/corners.test.ts`, `web/daylight-corners.test.ts`); laying out the points, smoothing and drawing the maps happen in the page itself and can hold it up for seconds with very large houses: covered by `server/project-author`; at most 200 walls in a storey, because surfaces are cut at them in the page itself (`kern/validate.test.ts`), though close to 200 crossing walls can still block it for minutes: covered by `server/project-author`; trees and fences have no points of their own; rays are traced in background workers that end with the next change (`web/daylight-corners.test.ts`); at each point only the 64 strongest lamps that show there count, found among the 512 strongest (`web/lamplight.test.ts`), with at most 256 rays to each; hundreds of lamps, above all together with large overlapping bodies, can still keep the workers busy for many minutes up to hours, while the page stays usable: covered by `server/project-author` |
| Valid house with very many materials, rooms, pieces of furniture or lamps freezes checking, comparison or view | at most 200 materials, and in each storey 200 rooms and 500 pieces of furniture (`kern/materials.test.ts`) and 200 lamps (`kern/lamps.test.ts`); finding places for assumed lamps in 200 rooms of 500 crossing corners can still block the page for half a minute for each storey, the area calculation for the same rooms even longer: covered by `server/project-author`; patterns are drawn only for surfaces that show them, in one fixed size whatever the measures say (`web/materials.test.ts`); textures are only named, `umgebung.json` limits their files |
| Valid house with very many openings and detailed outlines blocks the advice, in the page or in the command | an opening is compared only with rooms near it (`kern/advice.test.ts`); what is left is covered by `server/project-author` |
| Valid house with very much furniture or very many walls freezes the 2D plan | distances of furniture are calculated once per storey, the search for free places for texts is limited, what lies outside the page is not drawn, names are cut (`web/drawing.test.ts`); at most 200 walls in a storey (`kern/validate.test.ts`), though close to 200 walls that cross or form a grid can still block the page for seconds or longer: covered by `server/project-author` |
| Valid file with very many surfaces freezes the page while measuring | surfaces are prepared only when measuring is used, once per scene; a limited number of places to snap to is checked for each move (no test); very large files can still block the page for seconds: covered by `server/project-author` |
| Valid file with very many surfaces, or very many notes, freezes the page while notes are shown or pinned | surfaces are prepared only when a note hangs in the view or is being pinned, once per scene; whether icons are hidden is looked up again only when the view changes; at most 1000 point files (no test); very large files can still block the page for seconds: covered by `server/project-author` |
| A wrong dimension in the 2D plan is trusted | tested formulas (`kern/dimensions.test.ts`); a number without room is counted and named, never left out silently (`web/drawing.test.ts`); no old plan stays on screen after an error (`web/planview.test.ts`) |
| A wrong or outdated distance measured in the 3D view is trusted | tested formulas (`kern/measuring.test.ts`); measured on the drawn surfaces, where hidden corners, ground that is cut away and marks of the program do not count (`web/surfaces.test.ts`); all measurements disappear when another scene is shown (`web/measuring.test.ts`) |
| A wrong light is taken for the real one | "Vorschau" or a percentage until it is finished, a message when it, the light of the lamps or the corner shadows fail (`web/daylight-lamps.test.ts`); lamps hidden from a point do not take the place of those that show, as long as the latter are among the 512 strongest there (`web/lamplight.test.ts`); the panel says that corners are drawn somewhat darker than they would be; a missing place or height is named, never assumed; an impossible date is not taken over (`web/light.test.ts`) |
| More data than needed reaches the browser | unknown fields are refused (house, surroundings) or dropped (project, plot); notes, rooms, materials, furniture and lamps of neighbour models and paths of images and models are removed from the model; a problem message names the affected file |

## Accepted risks

- `server/local-processes`: other programs and users on the same computer can read the model and use the
  writing requests while the server runs. No login, because such programs can usually read and change the files anyway.
- `server/project-author`: whoever can write project files can disturb the display or the server. The files
  come from the user or from Claude Code on their behalf.
- `server/point-write-race`: a program that changes a point file in the instant between the fingerprint
  check and the swap loses its change. Node has no portable way to compare and swap a file in one step.
- `server/project-git-config`: filters set up in a project's `.git` folder run with the user's rights when states are
  listed or saved, hooks and signing programs when they are saved. Only open project folders from people you trust.
