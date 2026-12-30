# Checking rules: design

Issue #7. Decided under the owner's diy mandate of 2026-12-30. The owner decided: several clearly named values per
topic, the rule picks one; rule sets per German federal state, selectable, for now only Baden-Württemberg.

## Intent

While designing, one wants to see at once whether a change breaks a rule of the development plan or the building code,
by how much, and where the rule stands. A wrong "met" is worse than an "unclear".

- Goals: all rule types of `docs/projektformat.md`; results met, violated, warning or unclear with value, deviation and
  source; in the page, in `npm run pruefen` and in the comparison; a rule set for Baden-Württemberg.
- Non-goals: legal advice, completeness of the state's building code, choosing the rule set in the page, other states.
- Anti-goals: a rule fixed in the code; a guessed value; a result that hides what was measured.

## Approaches

1. **Named values with fixed formulas, rules as data (picked).** A rule names a value, a type and a limit.
2. A formula language in the rule files: flexible, but untested formulas would decide about violations.
3. Rules written as code per state: precise, but a rule in the code, and only developers could read or fix it.

Areas of overlapping outlines are computed with `clipper2-ts` (BSL-1.0, port of Clipper2, no dependencies).
`polygon-clipping` failed for some angles when house and terrace share an edge; that is the normal case here.

## Files

- Project: `regeln/*.json`, each `{ format: 1, regeln: [...] }`. Validated like all project files, last valid state kept.
- Program: `regelsaetze/<land>.json`, the same rules plus name, version of the law and kinds of areas (`gebiete`).
  `projekt.json` selects one with `regelsatz: { land, gebiet }`. A project rule with the same `id` replaces the one of the set.
- `grundstueck:<path>` names a list of points in `grundstueck.json`. The server resolves it; the page gets only the
  geometries that rules use.

## Values

All from the model, in `kern/measures.ts`. A value that cannot be computed is null with a reason, never estimated.

- Site coverage: outlines of all storeys united; optionally with terraces and outside stairs. Divided by the plot's area.
- Eaves: roof skin above the outer wall face. Ridge: highest line of the roof skin. Skin = underside of the rafters plus
  `dicke` divided by the cosine of the slope. Over NN, over the finished ground floor, or over the lowest, mean or highest
  terrain at the corners of the lowest storey.
- Storeys: all, or those marked `vollgeschoss: true`; unclear while one storey has no mark.
- Distance to the boundary: shortest between any storey's outline and the boundary; negative when the house crosses it
  (deepest corner, or middle of a part of the boundary inside the house).
- Setback reserve: for every outer wall the free depth in front of it minus the required depth; the smallest counts. Required
  depth = factor × wall height, at least a minimum. Wall height = mean over the wall's two corners from terrain to roof
  skin (or to the floor above), plus shares for steep roofs and for the gable. All numbers come from the rule.

## Results

- `max`, `min`, `genau`, `bereich`, `auswahl` compare a value. `innerhalb_flaeche`, `ausserhalb_flaeche` measure the area
  that lies wrong. `auf_linie` measures how far the best side of the house is from the line. `hinweis` is only shown.
- Unclear: no value; a corner outside the measured terrain (heights over terrain, setback); a terrace or outside stair
  higher than `aussen_bis` whose own reserve is too small; a kept rule while a point file cannot be read; geometry missing; a linked point (from the rule or from the point) that is not `geklaert` or
  `verworfen`, or does not exist. The value and deviation are still shown.
- `soll: true`: a warning instead of a violation.
- Differences below one millionth are rounding, not deviation.
- `npm run pruefen` lists the results; a violation is not a file error, so the exit code stays 0.

## Safety

Rule files are untrusted like all project files: schema, limits, no path outside the project; the state's name is matched
against the list of files, never used as a path.
