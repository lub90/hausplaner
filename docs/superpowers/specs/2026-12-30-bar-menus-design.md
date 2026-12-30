# Bar with menus and icons (#26)

**Why:** The bar mixed views, tools, analyses and export in one row. Things should be found quickly, also when more tools arrive.

**Decided by the owner:** groups in the bar that open as drop-down menus; icons together with text, on groups and entries.

| Group | Entries |
|---|---|
| Entwurf | variant, states, compare |
| Bewegen & Ansicht | entrance, 2D plan / 3D view, height lines |
| Werkzeuge | measuring, remove measurements, light |
| Auswertung | areas, floors, rules, advice |
| Notizen | points, talks |
| Export | floor plans as PDF |

- Escape in an open menu only closes it; a measurement that has begun stays.
- One menu at a time. Choosing an entry, Escape or a click elsewhere closes it. Arrow keys move inside an open menu and do not walk; with all menus closed they walk as before.
- An open panel is marked on its entry and on its closed group, and so is measuring while it is on. Height lines carry a check while on. They are on at the start, so they do not mark the group.
- The chosen variant stands next to the project name, because its list is now inside a menu.
- Notes and the side panel start below the bar, however many lines it takes.
- What the entries do stays the same. "Grundrisse" is now "Grundrisse als PDF", to tell it from the 2D plan.

## Approaches

- **Popover of the browser (chosen):** closing, one at a time and the layer on top come with it, so there is little code.
- Own menu code: the same behaviour by hand, more to test.
- `role="menu"`: does not allow the variant list inside; plain buttons in a popover are accessible without it.

Icons come from the package `lucide` (ISC). Only those used are built into the page, nothing is loaded from the network.
