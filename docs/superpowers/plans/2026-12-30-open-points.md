# Open points: plan

**Spec:** `docs/superpowers/specs/2026-12-30-open-points-design.md`. Inline, test-first.

- Task 1: `kern/notes.ts`: `parsePoint(text): Result<Point>`, `parseTalk(text): Result<Talk>`, `editPoint(text, data): string`,
  `filterPoints`, `agenda`, `noteHints` [security-critical: untrusted input]
- Task 2: `server/load.ts` loads both folders; `server/points.ts`: `savePoint` [security-critical: trust boundary] (point A)
- Task 3: POST `/api/punkte/speichern`
- Task 4: `kern/visit.ts`: `visit(world, place): Pose | null`
- Task 5: `web/points.ts`, `web/talks.ts`, print view
- Task 6: documents, example points

## Review focus

- File with Windows line ends, byte order mark or no front matter.
- Title that is empty after making a file name of it, or only umlauts and punctuation.
- Two points created at the same time; a number that exists in a faulty file.
- Point edited in a file while the form is open.
- Place in a storey or part the variant shown does not have.
