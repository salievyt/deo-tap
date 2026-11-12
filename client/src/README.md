# client/src — structure

```
main.tsx            entry: picks Landing / Privacy / App by URL
app/                cabinet (/app): App.tsx + shell.css, overview.css, tags.css
routes/             public pages: landing/, privacy/, auth/ (sign-in)
features/           cabinet modules: pages, menus, subscription, system-admin, tags, workspace
shared/             api client + types, businessDetails (public requisites)
styles/             global layer only: base.css (tokens, reset), ui.css (buttons,
                    forms, tables, badges, modal), editor.css (Pages + Menus editor layout)
```

Rules
- A component's CSS lives next to it and is imported by that component.
- `styles/` holds only what is shared by several features; do not add feature styles there.
- Cascade order is import order: `styles/index.css` first (via `main.tsx`), then `app/*.css`,
  then feature CSS. Keep shared rules in `ui.css` low-specificity so features can override.
- Colours and spacing come from the `:root` tokens in `styles/base.css`. The landing
  (`routes/landing/landing.css`) is scoped under `.lp` and defines its own tokens on purpose.
