// Regenerates every served icon from the cosmic newt's app-icon source in
// newt-brand/svg/. Run after any brand change:
//
//   node scripts/gen-brand-assets.mjs
//
// Why this exists rather than hand-exported PNGs in the repo: every artifact -
// favicons at four sizes, the iOS touch icon, the PWA tiles - is one drawing at
// a different size and corner. Deriving them here means a brand change is one
// commit plus one command, and the files in client/public can never drift from
// the source.
//
// Chromium does the rasterizing (Playwright is already a root devDependency
// for shots.mjs): SVG -> pixel is exactly what it is for, and unlike sharp or
// rsvg it needs no native dependency added to the allowScripts pin list.
import { chromium } from 'playwright';
import { mkdirSync, readFileSync, writeFileSync } from 'fs';
import { dirname, join } from 'path';
import { fileURLToPath } from 'url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const pub = (f) => join(root, 'client', 'public', f);

const ICON = readFileSync(join(root, 'newt-brand', 'svg', 'newt-app-icon-cosmic.svg'), 'utf8').trim();
// The supplied tile is 124 units square around a 100-unit drawing.
const TILE = 124;
const TILE_RECT = /<rect [^>]*\/>/;
const GROUND = ICON.match(TILE_RECT)[0].match(/fill="([^"]+)"/)[1];
const GLYPH = ICON.replace(/^<svg[^>]*>/, '').replace(/<\/svg>$/, '').replace(TILE_RECT, '');

/**
 * The tile without its rounded corners, for platforms that apply their own
 * mask. `scale` shrinks the newt about the center: Android crops a maskable
 * icon to whatever shape it likes, and only the middle 80% is promised.
 */
function fullBleed(scale = 1) {
  const at = 50 * (1 - scale);
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="-12 -12 ${TILE} ${TILE}" fill="none">`
    + `<rect x="-12" y="-12" width="${TILE}" height="${TILE}" fill="${GROUND}"/>`
    + `<g transform="translate(${at} ${at}) scale(${scale})">${GLYPH}</g></svg>`;
}

const browser = await chromium.launch();
const page = await browser.newPage();
console.log('gen-brand-assets:');

async function render(px, file, svg) {
  await page.setViewportSize({ width: Math.max(px, 64), height: Math.max(px, 64) });
  await page.setContent(
    `<body style="margin:0">${svg.replace('<svg ', `<svg width="${px}" height="${px}" style="display:block" `)}</body>`,
    { waitUntil: 'load' },
  );
  const out = pub(file);
  mkdirSync(dirname(out), { recursive: true });
  await (await page.$('svg')).screenshot({ path: out, omitBackground: true });
  console.log(`  client/public/${file} (${px}px)`);
}

// ── Favicons ──
// The tile rather than the bare newt. Indigo on a dark tab strip all but
// disappears; the tile brings its own ground, so one icon carries both.
writeFileSync(pub('favicon.svg'), ICON);
console.log('  client/public/favicon.svg');
for (const size of [16, 32, 48, 64]) await render(size, `favicon/favicon-${size}.png`, ICON);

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

// ── App icons ──
// apple-touch stays square - iOS applies its own mask.
await render(180, 'app-icons/apple-touch-icon-180.png', fullBleed());
// The same icon at the address iOS and link previews try without being told.
writeFileSync(pub('apple-touch-icon.png'), readFileSync(pub('app-icons/apple-touch-icon-180.png')));
await render(192, 'app-icons/icon-192.png', ICON);
await render(512, 'app-icons/icon-512.png', ICON);
await render(512, 'app-icons/icon-512-maskable.png', fullBleed(0.8));

await browser.close();
console.log('done.');
