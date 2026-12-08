import { useEffect } from 'react';

/**
 * Publishes how much of the window the on-screen keyboard is covering, as
 * `--kb-inset` on <html>, so any full-height surface can subtract it:
 *
 *   .overlay { position: fixed; inset: 0; bottom: var(--kb-inset, 0px); }
 *
 * Why this rather than `interactive-widget=resizes-content` on the viewport
 * meta: that is Chromium-only. WebKit never shrinks the layout viewport for the
 * keyboard, so a `position: fixed; inset: 0` element keeps its full height and
 * everything in its bottom half - which on a writing surface is the line being
 * typed - sits behind the keyboard. The visual viewport is the only thing on
 * iOS that knows the keyboard is there at all.
 *
 * Mounted once, at the app root. It costs two listeners and writes a custom
 * property; surfaces opt in by reading it.
 */

const VAR = '--kb-inset';
// Under this it isn't a keyboard, it's browser chrome: the address bar
// collapsing on scroll moves the visual viewport by 40-70px, and a console that
// resized itself every time the toolbar slid away would be worse than one that
// ignored the keyboard.
const MIN_KEYBOARD = 90;

// The two brakes on publishing, and why both exist.
//
// A write to `--kb-inset` is not cheap: the property is inherited by every
// element in the document, so each one dirties style resolution for the whole
// page - on the order of tens of milliseconds per write on a feed-sized DOM on
// a phone. The geometry this hook reads is also not steady while someone is
// typing: WebKit scrolls the visual viewport to keep the caret in view, which
// moves `offsetTop` a line at a time. Publishing every shift turned typing into
// a feedback loop - the write re-laid out the fixed surfaces (the notes console
// positions itself with `bottom: var(--kb-inset)`), the shift moved the caret's
// place in the viewport, the caret's move caused the next scroll, and the main
// thread stayed saturated for as long as the typing lasted. The symptom was
// typing that stops dead for a moment and then delivers every queued keystroke
// at once.
//
// SETTLE_MS waits for the geometry to be still before a value is published, so
// a burst of caret-reveal shifts becomes the one value it was heading toward
// instead of a write per frame. MIN_JUMP_PX then ignores wobble too small to be
// a real change in keyboard height while one is already up - a keyboard does not
// grow or shrink a few pixels between keystrokes; only a different keyboard, a
// rotation, or the accessory bar swapping moves it by more. Together they take
// the per-keystroke writes from "every frame" to "none", while every transition
// that matters (open, close, a genuinely different keyboard) still publishes.
const SETTLE_MS = 200;
const MIN_JUMP_PX = 16;

export function useKeyboardInset() {
  useEffect(() => {
    const vv = window.visualViewport;
    if (!vv) return;

    const root = document.documentElement;
    let raf = 0;
    let settle: ReturnType<typeof setTimeout> | null = null;

    // The value currently published, as a number. Empty before the first write
    // (tokens.css owns the zero), and NaN never survives parseInt into a
    // comparison that matters.
    const publishedPx = () => {
      const n = parseInt(root.style.getPropertyValue(VAR), 10);
      return Number.isFinite(n) ? n : 0;
    };

    const write = (px: number) => {
      if (root.style.getPropertyValue(VAR) !== `${px}px`) {
        root.style.setProperty(VAR, `${px}px`);
      }
      root.classList.toggle('kb-open', px > 0);
    };

    const apply = () => {
      raf = 0;
      // The gap between the bottom of the visual viewport and the bottom of the
      // layout viewport. `offsetTop` matters because WebKit scrolls the visual
      // viewport up when the keyboard opens, and a fixed element is positioned
      // against the layout viewport regardless.
      const occluded = window.innerHeight - vv.height - vv.offsetTop;
      const px = occluded > MIN_KEYBOARD ? Math.round(occluded) : 0;
      const now = publishedPx();

      // Already showing this value - whatever moved, it landed where the page
      // already is. Drop any publish still pending so a value the geometry has
      // since returned from is not written after the fact.
      if (px === now) {
        if (settle) { clearTimeout(settle); settle = null; }
        return;
      }
      // Wobble under a keyboard that is up is caret-reveal scrolling, not a new
      // keyboard height, and publishing it is what fed the loop.
      if (now > 0 && px > 0 && Math.abs(px - now) < MIN_JUMP_PX) {
        if (settle) { clearTimeout(settle); settle = null; }
        return;
      }
      // Something real moved. Hold the write until the geometry has been still
      // for a beat, re-measuring on every event that arrives meanwhile.
      if (settle) clearTimeout(settle);
      settle = setTimeout(() => { settle = null; write(px); }, SETTLE_MS);
    };

    // Both events can fire several times per keyboard animation frame.
    const schedule = () => { if (!raf) raf = requestAnimationFrame(apply); };

    apply();
    vv.addEventListener('resize', schedule);
    vv.addEventListener('scroll', schedule);
    return () => {
      if (raf) cancelAnimationFrame(raf);
      if (settle) clearTimeout(settle);
      vv.removeEventListener('resize', schedule);
      vv.removeEventListener('scroll', schedule);
      root.style.removeProperty(VAR);
      root.classList.remove('kb-open');
    };
  }, []);
}
