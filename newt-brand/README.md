# newt — brand assets (Pond)

The "newt" mascot for a calm feed reader: a top-down newt in an open curl —
head upper right, tail sweeping round underneath — fitted to a square. Flat
silhouette, tapered body, four soft limbs, no eyes by default. Brand direction:
**Pond** — fern for the mark, ember for the one thing to tap.

## Colourways

| Role | Hex | Used for |
|---|---|---|
| Fern (dark theme) | `#9BCB5E` | the mark on dark surfaces |
| Fern text / light-theme body | `#3F6B14` | the mark on light surfaces, headlines in fern |
| Fern dots & fills | `#5E9A22` | unread dots, favicons that must carry both tab bars |
| Ember | `#FF8A3D` | actions — fill never changes between themes |
| Ember ink | `#1A0E05` | text on an ember fill |
| Ember as text (light) | `#B84E06` | ember-colored text on light paper |
| Pond ground | `#0F1411` | dark app background, app-icon ink |

Type: **Fraunces** (serif) for headlines and the wordmark; **Inter** for all UI.
The wordmark "newt" is Fraunces 600, lowercase, tracking -0.03em, set to the
right of the simplified mark with a 10px gap.

## What's here

- `svg/newt-mark-{dark,light}.svg` — full detail with toes. 40px and up.
- `svg/newt-mark-simplified-{dark,light}.svg` — heavier body, no toes. Headers,
  favicon, app icon, anything under 40px.
- `svg/newt-mark-eyes-{dark,light}.svg` — optional large-size version with
  raised eyes (ember iris, dark pupil).
- `svg/newt-mark-climb-{dark,light}.svg` — alternate S pose, for empty states
  and splash art.
- `app-icons/icon-512-ember.png`, `icon-512-mono.png` — the two colorways that
  are *not* shipped to the app, for decks and stores.

Everything the app actually serves lives in `client/public/` and is generated —
see below. This folder holds the supplied sources plus the off-menu colorways;
it deliberately does not duplicate the served rasters, so there is exactly one
copy of each artifact.

## Regenerating the served assets

```bash
node scripts/gen-brand-assets.mjs     # or: npm run brand:assets
```

Writes `client/public/favicon.svg` (theme-aware: dark fern unless the OS says
light) plus `favicon/favicon-{16,32,48,64,ember-32,mono-32}.png` and
`app-icons/{apple-touch-icon-180,icon-192,icon-512,icon-512-maskable}.png`,
all derived from the SVG sources above — recolor, scale, center. Chromium does
the rasterizing (Playwright, already a devDependency); no native image stack.
Run it after any change to the sources or the palette, and commit the results.

App-icon shape rules: rounded tiles carry ~26% corner radius; the maskable tile
is full-bleed with the glyph pulled into Android's safe zone; the touch icon
stays square because iOS applies its own mask. Default colorway is dark ink on
the fern tile.

## HTML

```html
<link rel="icon" href="/favicon.svg" type="image/svg+xml">
<link rel="icon" href="/favicon/favicon-32.png" sizes="32x32">
<link rel="apple-touch-icon" href="/app-icons/apple-touch-icon-180.png">
```

## manifest.webmanifest

```json
{
  "icons": [
    { "src": "/app-icons/icon-192.png",          "sizes": "192x192", "type": "image/png" },
    { "src": "/app-icons/icon-512.png",          "sizes": "512x512", "type": "image/png" },
    { "src": "/app-icons/icon-512-maskable.png", "sizes": "512x512", "type": "image/png", "purpose": "maskable" }
  ]
}
```

## Provenance note

The eight SVG sources arrived from the design canvas with C2PA content-credential
metadata attached. It was stripped before these files entered the repo: the
geometry is unchanged, but the manifests do not ship in a product's asset tree.