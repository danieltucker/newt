// Regenerates every raster and the scalable favicon from the Pond mark sources
// in newt-brand/svg/. Run after any brand change:
//
//   node scripts/gen-brand-assets.mjs
//
// Why this exists rather than hand-exported PNGs in the repo: the mark is one
// flat silhouette per cut, so every artifact - favicons at five sizes, the iOS
// touch icon, the PWA tiles in three colorways - is the same geometry through
// a recolor and a scale. Deriving them here means a palette change is one
// commit plus one command, and the files in client/public can never drift from
// the sources in newt-brand again.
//
// Chromium does the rasterizing (Playwright is already a root devDependency
// for shots.mjs): SVG -> pixel is exactly what it is for, and unlike sharp or
// rsvg it needs no native dependency added to the allowScripts pin list.
import { chromium } from 'playwright';
import { mkdirSync, readFileSync, writeFileSync } from 'fs';
import { dirname, join } from 'path';
import { fileURLToPath } from 'url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const src = (name) => {
  const s = readFileSync(join(root, 'newt-brand', 'svg', name + '.svg'), 'utf8');
  return s.replace(/^<\?xml[^>]*\?>\s*/, '');
};
// The inner markup of a mark SVG, ready to drop into another <svg>.
const inner = (name) => src(name).replace(/^<svg[^>]*>/, '').replace(/<\/svg>\s*$/, '');
// Every supplied cut carries exactly one body hex per colorway (verified when
// the set arrived), so a recolor is a string swap - nothing else in the file
// can collide with these literals except the eyes' iris/pupil, which are not
// among them and stay put.
const recolor = (markup, from, to) => markup.split(from).join(to);

// The drawing's own bounds across the viewBox, measured once from the parsed
// coordinates so tiles can center the glyph instead of guessing. Includes the
// limb/toe strokes' half-width so round caps are not clipped off the edge.
const BBOX = (() => {
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  const m = inner('newt-mark-simplified-dark');
  for (const d of m.matchAll(/d="([^"]+)"/g)) {
    const nums = d[1].match(/-?\d+(\.\d+)?/g).map(Number);
    for (let i = 0; i + 1 < nums.length; i += 2) {
      x0 = Math.min(x0, nums[i]); x1 = Math.max(x1, nums[i]);
      y0 = Math.min(y0, nums[i + 1]); y1 = Math.max(y1, nums[i + 1]);
    }
  }
  for (const c of m.matchAll(/<circle[^>]*cx="([\d.]+)"[^>]*cy="([\d.]+)"[^>]*r="([\d.]+)"/g)) {
    x0 = Math.min(x0, +c[1] - +c[3]); x1 = Math.max(x1, +c[1] + +c[3]);
    y0 = Math.min(y0, +c[2] - +c[3]); y1 = Math.max(y1, +c[2] + +c[3]);
  }
  return { x0: x0 - 3, y0: y0 - 3, x1: x1 + 3, y1: y1 + 3 }; // 3 = widest stroke half-width
})();

// One rendered artifact. `out` is where the PNG lands (absolute - the served
// tree and the brand folder take different roots and relative escapes through
// them were how the first draft wrote tiles into the source tree).
async function render(page, { px, out, markup }) {
  await page.setViewportSize({ width: Math.max(px, 64), height: Math.max(px, 64) });
  await page.setContent(
    `<body style="margin:0"><svg xmlns="http://www.w3.org/2000/svg" width="${px}" height="${px}" viewBox="0 0 100 100" fill="none" style="display:block">${markup}</svg></body>`,
    { waitUntil: 'load' },
  );
  const el = await page.$('svg');
  mkdirSync(dirname(out), { recursive: true });
  await el.screenshot({ path: out, omitBackground: true });
  console.log(`  ${out.slice(root.length + 1)} (${px}px)`);
}

// A tile: colored square (rx = corner radius, 0 = full bleed) with the glyph
// scaled to `glyph` of the tile and centered on its measured bounds.
function tileSvg({ tile, ink, rx = 0, glyph = 0.62, cut = 'newt-mark-simplified-dark' }) {
  const gw = BBOX.x1 - BBOX.x0, gh = BBOX.y1 - BBOX.y0;
  const w = glyph * 100;
  const s = w / gw;
  const h = gh * s;
  const tx = (100 - w) / 2 - BBOX.x0 * s;
  const ty = (100 - h) / 2 - BBOX.y0 * s;
  // Always drawn, square corners included. It was skipped at rx 0 once, which
  // shipped the touch and maskable icons as dark ink on nothing: iOS paints a
  // transparent touch icon black, so the newt on the home screen disappeared.
  const rect = `<rect width="100" height="100" rx="${rx}" fill="${tile}"/>`;
  return `${rect}<g transform="translate(${tx.toFixed(2)} ${ty.toFixed(2)}) scale(${s.toFixed(4)})">${recolor(inner(cut), '#9BCB5E', ink)}</g>`;
}

// Bare mark, no tile - favicons and mono contexts.
function markSvg({ ink, cut = 'newt-mark-simplified-dark' }) {
  return recolor(inner(cut), '#9BCB5E', ink);
}

const FERN = '#9BCB5E';      // brand primary, dark theme
const MOSS = '#3F6B14';      // fern as text/light-theme body
const DOT = '#5E9A22';       // fern dots-and-fills tone
const EMBER = '#FF8A3D';
const GROUND = '#0F1411';
const MIST = '#EDEFE6';
const EMBER_INK = '#1A0E05';

const browser = await chromium.launch();
const page = await browser.newPage();
console.log('gen-brand-assets:');

// ── The scalable favicon ──
// Two groups, one geometry: the dark fern shows unless the OS says light, where
// CSS flips to the moss. Browsers without the media query keep the first group,
// which is the app's default theme - so an unsupported browser gets a correct
// mark rather than two overlapping ones.
{
  const d = recolor(inner('newt-mark-simplified-dark'), '#9BCB5E', FERN);
  const l = recolor(inner('newt-mark-simplified-light'), '#3F6B14', MOSS);
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100" fill="none"><style>.l{display:none}@media (prefers-color-scheme:light){.d{display:none}.l{display:inline}}</style><g class="d">${d}</g><g class="l">${l}</g></svg>`;
  mkdirSync(join(root, 'client', 'public'), { recursive: true });
  writeFileSync(join(root, 'client', 'public', 'favicon.svg'), svg);
  console.log('  favicon.svg (theme-aware)');
}

// ── Favicons ──
// Transparent background, so the mark has to carry both tab bars on its own:
// the mid fern (#5E9A22) is the tone that clears 3:1 against white *and*
// against near-black. The alternates keep their old jobs - ember pops in busy
// tab bars, mono sits on dark surfaces.
const pub = (f) => join(root, 'client', 'public', f);
for (const size of [16, 32, 48, 64]) {
  await render(page, { px: size, out: pub(`favicon/favicon-${size}.png`), markup: markSvg({ ink: DOT }) });
}
// /favicon.ico is asked for by address, whatever the page links: by crawlers,
// feed readers and older browsers. Without a file there, nginx answered with
// the app's own HTML. An .ico is a directory of images, and each may be a PNG.
{
  const images = [16, 32, 48].map(size => ({ size, png: readFileSync(pub(`favicon/favicon-${size}.png`)) }));
  const head = Buffer.alloc(6 + 16 * images.length);
  head.writeUInt16LE(1, 2);
  head.writeUInt16LE(images.length, 4);
  let offset = head.length;
  images.forEach(({ size, png }, i) => {
    const at = 6 + 16 * i;
    head.writeUInt8(size, at);
    head.writeUInt8(size, at + 1);
    head.writeUInt16LE(1, at + 4);
    head.writeUInt16LE(32, at + 6);
    head.writeUInt32LE(png.length, at + 8);
    head.writeUInt32LE(offset, at + 12);
    offset += png.length;
  });
  writeFileSync(pub('favicon.ico'), Buffer.concat([head, ...images.map(i => i.png)]));
  console.log('  client/public/favicon.ico (16, 32, 48)');
}
await render(page, { px: 32, out: pub('favicon/favicon-ember-32.png'), markup: markSvg({ ink: EMBER }) });
await render(page, { px: 32, out: pub('favicon/favicon-mono-32.png'), markup: markSvg({ ink: MIST }) });

// ── App icons ──
// Fern is the default colorway: dark ink on the bright tile, per the sheet.
// Rounded tiles carry ~26% corners; the maskable one is full bleed with the
// glyph pulled in to the safe zone (55%), because Android crops what it likes.
// apple-touch stays square - iOS applies its own mask.
await render(page, { px: 180, out: pub('app-icons/apple-touch-icon-180.png'), markup: tileSvg({ tile: FERN, ink: GROUND }) });
// The same icon at the address iOS and link previews try without being told.
writeFileSync(pub('apple-touch-icon.png'), readFileSync(pub('app-icons/apple-touch-icon-180.png')));
await render(page, { px: 192, out: pub('app-icons/icon-192.png'), markup: tileSvg({ tile: FERN, ink: GROUND, rx: 26 }) });
await render(page, { px: 512, out: pub('app-icons/icon-512.png'), markup: tileSvg({ tile: FERN, ink: GROUND, rx: 26 }) });
await render(page, { px: 512, out: pub('app-icons/icon-512-maskable.png'), markup: tileSvg({ tile: FERN, ink: GROUND, glyph: 0.55 }) });

// ── Brand colorways beyond the shipped set ──
// Ember and Mono live in newt-brand (not client/public) the way their favicon
// alternates do: available for decks and stores, not served to the app.
const brand = (f) => join(root, 'newt-brand', 'app-icons', f);
await render(page, { px: 512, out: brand('icon-512-ember.png'), markup: tileSvg({ tile: EMBER, ink: EMBER_INK, rx: 26 }) });
await render(page, { px: 512, out: brand('icon-512-mono.png'), markup: tileSvg({ tile: GROUND, ink: MIST, rx: 26 }) });

await browser.close();
console.log('done.');