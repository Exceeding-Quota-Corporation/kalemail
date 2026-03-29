# Kalemail

Desktop email client built with Rust/Tauri v2 + SolidJS.

## Dev commands

- `pnpm tauri dev` — run the app in dev mode
- `cargo check` — check Rust compilation
- `pnpm tauri build` — production build

## Coding principles

### CSS: Use variables, not inline overrides

When changing colors, spacing, or other design tokens, update the CSS custom property definition in `:root`, not the individual element. If a value isn't already a variable and it should be reusable, create one.

```css
/* Good: update the variable */
:root { --text-secondary: rgb(145, 146, 167); }

/* Bad: override on the element */
.folder-item { color: rgb(145, 146, 167); }
```

### Prefer systematic changes over one-off fixes

When making a change, consider whether it should apply broadly. If you're fixing a color on one element, ask whether the variable it uses is wrong — fix the variable, not the element. The goal is consistency: a single source of truth for each design decision.
