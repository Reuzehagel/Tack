# Motion

- Motion, by how often a thing is seen:
  - Menus, pickers and the command palette open instantly and fade out over 150ms (`popup` in `styles.ts`). Popovers and dialogs also animate in (`popupWithEnter`, Dialog's 350ms), and exit faster than they enter.
  - Hovers, rows and keystrokes change instantly or within 150ms, on color only.
  - Buttons scale to 0.96 on press (`motion-safe:not-data-disabled:active:scale-96`), so not with reduced motion on, where the hover color is the feedback. A button that opens a menu, like Filter, doesn't: the menu opens on press and takes focus, which ends `:active`, and that's kept, because ui-sdk re-measures the trigger every frame, so a scaling trigger drags its menu with it. The menu appearing is the press feedback.
  - Switch thumbs and the segmented control indicator move with `ease-spring`. The indicator slides only after someone picks (`picked` in `segmented-control.tsx`): it is measured a few frames after mounting, so a slide from the start would replay on every page that renders one.
  - Name the properties (`transition-[opacity,scale]`), never `transition-all`. Animate `translate`, not `left`.
  - Scale and movement go behind `motion-safe:`, and opacity runs for everyone. Not `motion-reduce:transition-none`.
  - The theme switch turns transitions off for one frame (`color-scheme.tsx`), so new color transitions are safe.
- Not `duration-*` or `ease-*` on an element that shouldn't animate yet, put them in the same conditional class as its `transition-[...]`: alone they animate every property, since `transition-property` starts as `all`.
