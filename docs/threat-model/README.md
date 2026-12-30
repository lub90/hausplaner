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
- Project files to server (validated on load)
- Server to git (only asks for the path of the push hook)

## Security invariants

1. The server listens on 127.0.0.1 only.
2. Requests with a foreign Host header are refused; no CORS header is sent.
3. The HTTP interface is read-only (GET).
4. References in project files never lead outside the project, also through links.
5. Raw project files are not served, only known fields of validated files.
6. The program never pushes and sets up no remote.

## Attack scenarios

Tests are in `server/server.test.ts` unless the table says otherwise.

| Scenario | Protection |
|---|---|
| DNS rebinding | Host check |
| Foreign page embeds, loads or subscribes to the model | CORP, nosniff, CSP `frame-ancestors`, no CORS, `Sec-Fetch-Site` check |
| Access from the network | binding to 127.0.0.1 |
| Path traversal to files outside the page | normalised path must stay in `dist/` |
| Project reference leaves the folder | realpath check |
| Broken or very large file | schema, last valid state, 5 MB limit |
| Confidential project pushed by mistake | warning when git would run no `pre-push` hook (missing, or not executable outside Windows) |
| Text from project files runs as code in the page | shown only as text or drawn on a canvas, only numbers reach the shader, CSP `script-src 'self'` (no test) |
| Valid file with extreme sizes freezes the view | limits for coordinates, sizes and number of steps (`kern/validate.test.ts`) |
| Private data or machine details in older commits of a branch | local git hooks; check the whole branch history before pushing, not only the final diff |
| More data than needed reaches the browser | unknown fields are refused (house) or dropped (project, plot) |

## Accepted risks

- `server/local-processes` (proposed): other programs and users on the same computer can read the model while the
  server runs. No login, because such programs can usually read the files anyway.
- `server/project-author` (proposed): whoever can write project files can disturb the display or the server. The files
  come from the user or from Claude Code on their behalf.
