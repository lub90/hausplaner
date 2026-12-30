# Compare two variants or states: design

Issue #5. Decided under the owner's diy mandate of 2026-12-30. Builds on saved states (#4).

## Intent

After a few rounds of changes nobody remembers what exactly is different. The comparison shows it, as a list with
dimensions and by switching the view at the same place.

- Goals: any two pairs of variant and state; list by `id`; switching in 3D; rooms.
- Non-goals: merging designs, comparing plots. Areas (#8) and rule results (#7) follow in their issues.
- Anti-goal: a comparison that looks right but uses a stale or invalid design.

## Approaches

1. **Pure function in `kern/`, called by the page (picked).** Tested without a browser; old houses already come from
   `/api/haus`.
2. Comparison on the server: a new request without a benefit, since the page needs both houses for the view anyway.
3. A generic JSON diff: no knowledge of units and geometry, reports a turned wall axis or another first corner as a change.

## Behaviour

- Parts match by kind and `id`: house position, storeys, walls, openings, rooms, stairs, floor build-ups, roof, terraces,
  outside stairs. Each is added, removed, moved (only its place differs) or changed (dimensions or properties differ),
  with old and new values.
- An opening is compared by its real place in the house, not by its distance on the wall. Outlines are compared
  independent of first corner and direction. Differences below half a millimetre do not count.
- Rooms show area and outer dimensions.
- "Current" means the file on disk. If it is invalid, there is a message and no comparison. The same for an old
  state that is no longer valid.
- Switching keeps place and viewing direction; switching back returns to the same floor.
