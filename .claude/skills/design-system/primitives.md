# Writing or changing a primitive

- Single-part primitives are `export default function Button`. Composable ones export named parts from one file.
- Every look a primitive allows is a prop with a closed union: `variant`, `size` or `tone`, typed `keyof typeof variants` from the map in the file. A new look is a new key in that map.
- Props types use `Placed<T>` from `src/design-system/placed.ts`: native props, `className` as a plain string.
- Style ui-sdk state with its data attributes: `data-highlighted:`, `data-disabled:`, `data-starting-style:`, `aria-pressed:`.
- Popups, popup items and field triggers share the class strings in `src/design-system/styles.ts`. A new popup primitive uses them instead of copying them. They set icons to `text-fg-muted` through `[:where(&)_svg]:`, which adds no specificity, so an icon's own color class still wins. Popups, dialogs and tooltips also take `text-start`: they inherit `text-align` from where they sit in the DOM, even in the top layer, so a row menu's dialog in a `text-right` table cell would read right-aligned.
