# Threat model

Local tool: reads one confidential house project and shows it in the browser on the same computer.

## Assets

- Project data: plot, neighbours, designs, notes, raw files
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
- Server to git (only asks for the path of the push hook)

## Security invariants

1. The server listens on 127.0.0.1 only.
2. Requests with a foreign Host header are refused; no CORS header is sent.
3. The HTTP interface is read-only (GET).
4. References in project files never lead outside the project, also through links.
5. Raw project files are not served, only known fields of validated files. The one exception: JPEG, PNG and
   WebP images that the last valid `umgebung.json` names. They are requested by id, never by path, and are
   sent unchanged, including any metadata in them.
6. The program never pushes and sets up no remote.

## Attack scenarios

Tests are in `server/server.test.ts` unless the table says otherwise.

| Scenario | Protection |
|---|---|
| DNS rebinding | Host check |
| Foreign page embeds, loads or subscribes to the model | CORP, nosniff, CSP `frame-ancestors`, no CORS, `Sec-Fetch-Site` check |
| Access from the network | binding to 127.0.0.1 |
| Path traversal to files outside the page | normalised path must stay in `dist/` |
| Project reference (also a model of a neighbour) leaves the folder | realpath check on loading, for images again on every request |
| Image route used to read other files | lookup by id among the named images, type recognised by content, regular files only |
| Image file carries script | no SVG, nosniff, CSP |
| Photo carries place and time of the shot | images only reach the local browser; `docs/projektformat.md` asks to remove people, number plates and metadata first (no technical check) |
| Small image with huge dimensions freezes the browser | limit for width and height, read from the header; a JPEG with unusual blocks before its size is refused |
| Broken or very large file | schema, last valid state, 5 MB limit; images 10 MB, a bad image is reported and the rest is shown |
| Confidential project pushed by mistake | warning when git would run no `pre-push` hook (missing, or not executable outside Windows) |
| Text from project files runs as code in the page | shown only as text or drawn on a canvas, only numbers reach the shader, CSP `script-src 'self'` (no test) |
| Valid file with extreme sizes freezes the view | limits for coordinates, sizes, number of steps, dormers, roof parts, landings, outbuildings, neighbour models and terrain steps and parts of the surroundings, in total for fences, images, corners and edges of terrain steps, walls and openings of a neighbour model (`kern/validate.test.ts`, `kern/surroundings.test.ts`, `kern/steps.test.ts`, `kern/rooftop.test.ts`); many steps under many areas can still be slow |
| Valid file with an unusual combination of parts stops the view | references between parts are checked on loading; an error while drawing is shown as a message (no test) |
| Private data or machine details in older commits of a branch | local git hooks; check the whole branch history before pushing, not only the final diff |
| More data than needed reaches the browser | unknown fields are refused (house, surroundings) or dropped (project, plot); notes, rooms of neighbour models and paths of images and models are removed from the model; a problem message names the affected file |

## Accepted risks

- `server/local-processes`: other programs and users on the same computer can read the model while the
  server runs. No login, because such programs can usually read the files anyway.
- `server/project-author`: whoever can write project files can disturb the display or the server. The files
  come from the user or from Claude Code on their behalf.
