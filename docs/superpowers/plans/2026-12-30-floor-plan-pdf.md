# Floor plan PDF plan (#10)

**Goal:** A3 PDF per variant and state, exactly to scale. **Spec:** ../specs/2026-12-30-floor-plan-pdf-design.md

## Review Focus

- Outline that does not start at 0/0, turned house (north arrow), L-shaped storey, storey without walls or rooms, long names,
  very small rooms, house too large for the page, letters outside Latin-1, unknown scale, invalid house, no git.

- [ ] Task 1: `kern/plan.ts` `floorPlan(house, storey)`; `kern/plan.test.ts` first
- [ ] Task 2: `server/pdf.ts` `floorPlanPdf(house, info, scale)`; `server/pdf.test.ts` reads the file back with `pdfjs-dist`
  and measures walls, scale bar and page size
- [ ] Task 3: `States.current`, route [security-critical: untrusted input], panel; tests first
- [ ] Task 4: docs, threat model, `.gitignore`, browser check, look at the rendered page
