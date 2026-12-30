# 2D floor plan in the program: plan

> Executed inline with superpowers:executing-plans, test-first (chosen in a diy run: few tasks that depend on each other).

**Goal:** Each storey as a dimensioned 2D plan on screen that always matches the 3D view.

**Architecture:** `kern/dimensions.ts` calculates dimensions from the model, `web/drawing.ts` turns plan and dimensions into
shapes in pixels (pure), `web/planview.ts` puts them on the page as SVG and handles the mouse. `web/main.ts` only switches.

**Tech stack:** TypeScript, SVG, vitest; no new package.

**Spec:** `docs/superpowers/specs/2026-12-30-floor-plan-2d-design.md`

## Global constraints

- Calculated from the model, shown in metres to the centimetre. German texts only in `web/texts.ts`.
- Names from project files are text, never markup. Invented data only.
- The height lines come from `FloorPlan.heights`, so #17 (`kern/heights.ts`, dormers) replaces them in one place.

## Review focus

- Open plan: a boundary between two rooms without a wall is no wall; dimensions go on to the next wall.
- Wall ends that miss each other by millimetres must not create dimensions of slivers.
- Furniture that overlaps a wall or other furniture: distance 0, never negative or to something behind.
- A lamp or cupboard hung above other furniture is no obstacle for it.
- Storey without walls, without rooms or without furniture: a plan without these dimensions, no crash.
- Valid files with thousands of corners must not freeze the page.

## Task 1: dimensions (`kern/dimensions.ts`, test `kern/dimensions.test.ts`)

```ts
interface Span { from: Vec2; to: Vec2; length: number }
clearSpans(house, storey): Span[]                                    // wall to wall, both directions, one per section
heightSpans(house, storey, heights: FloorPlan['heights']): (Span & { height: number })[]
furnitureGaps(house, storey): (id: string) => Record<'front'|'right'|'back'|'left', Span | null>
```

- [ ] Tests: test house 9.40 and 7.40; L-shape gives four sections; opening in a wall does not let a span through; open rooms
  measured together; gap of 5 mm between walls ignored; slanted wall gives the width at both ends; turned house has the same
  lengths; height lines at (h − knee wall) / tan(slope) − wall thickness; wall at another place in the storey; furniture against
  wall, against furniture, turned by 30°, overlapping, hung above, without walls.
- [ ] Implement: areas between walls = storey outline without full wall outlines; each area is cut into bands at its corners in a
  frame along its longest side; bands with equal ends count once, bands under 5 cm are dropped.

## Task 2: drawing (`web/drawing.ts`, test `web/drawing.test.ts`)

```ts
interface View { scale: number; x: number; y: number }                // pixels per metre; pixel of the house's origin
fit(box, width, height): View; zoom(view, factor, at: Vec2): View; toPixel(view, p): Vec2; toHouse(view, p): Vec2
drawPlan(model: PlanModel, view: View): { shapes: Shape[]; hidden: number }
furnitureAt(storey, p: Vec2): string | null
```

- [ ] Tests: y points up; zoom keeps the place under the mouse; size of text does not change with the scale; no two texts
  overlap; texts without room are counted in `hidden` and appear on zooming in; only the chosen furniture has gaps, with the switch all
  have; height lines and their dimensions go together; the topmost furniture is hit.

## Task 3: page (`web/planview.ts`, `web/main.ts`, `web/index.html`, `web/style.css`, `web/texts.ts`, test `web/planview.test.ts`)

```ts
class PlanView { constructor(root: HTMLElement, source: { house(): House | null; viewer(): Viewer | null; close(): void }); open(): void; close(): void; update(): void; readonly shown: boolean }
```

- [ ] Tests: opens on the storey of the viewer, else the ground floor; keeps the chosen storey on an update; a vanished storey or
  furniture is let go; markup in names stays text; no house gives a message; a failing drawing gives a message.
- [ ] Look at the example house in the browser.

## Task 4: documents (README, requirements, architecture, threat model, spec)
