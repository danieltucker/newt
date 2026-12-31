# newt - brand assets (cosmic)

A top-down newt in an open curl - head upper right, tail sweeping round
underneath - fitted to a square. Flat indigo silhouette, tapered body, four soft
limbs, scattered with gold stars.

| Role | Hex |
|---|---|
| Body, dark backgrounds | `#4A58B0` |
| Body, light backgrounds | `#1E2550` |
| Stars and irises | `#F4D675` |
| App-icon tile / body on it | `#0A0C14` / `#3A4688` |
| Ember (actions) / ink on it | `#FF8A3D` / `#1A0E05` |

Wordmark: "newt" in Fraunces 600, lowercase, tracking -0.03em, right of the
simplified mark with a 10px gap.

## svg/

- `newt-mark-cosmic-*` - full detail: toes, small stars, eyes. 60px and up.
- `newt-mark-cosmic-no-eyes-*` - the same without eyes.
- `newt-mark-cosmic-simplified-*` - heavier body, no toes, eight larger stars.
  Headers and anything under 60px.
- `newt-mark-cosmic-climb-*` - alternate S pose, for empty states and splash art.
- `newt-app-icon-cosmic` - the tile. Favicon and every app icon.

The files without "cosmic" in the name, and `app-icons/`, are the previous green
Pond set, kept for reference. Nothing reads them.

## Regenerating what the app serves

`npm run brand:assets` derives every favicon and app icon in `client/public/`
from `newt-app-icon-cosmic.svg`. Bump `?v=` in `client/index.html` and
`client/public/manifest.webmanifest` afterwards, or browsers keep the old ones.
