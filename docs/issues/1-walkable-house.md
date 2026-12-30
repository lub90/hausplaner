---
id: 1
title: Walkable house with live update
status: in progress
priority: high
type: feature
---

Build steps 1 to 3 of `docs/anforderungen.md`.

## Acceptance criteria

- [ ] `npm start -- --projekt <folder>` loads a project and shows terrain, plot boundary, neighbours and a house
- [ ] The house can be walked inside and outside with W, A, S, D and the mouse, including stairs
- [ ] Saving a project file updates the view at once and keeps the viewer's position
- [ ] With an invalid file the last valid state stays visible, together with an error message
- [ ] `npm run pruefen -- --projekt <folder>` checks a project
- [ ] A guide lets Claude Code change a variant; tested with real changes
- [ ] An invented example project lies in `beispiele/musterhaus/`
