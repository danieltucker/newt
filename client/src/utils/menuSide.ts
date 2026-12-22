/**
 * Which way a small anchored menu should open.
 *
 * Down is the default, since that is where a menu is expected. It goes up only
 * when it would not fit below and there is more room above: a menu that fits
 * neither way takes the roomier side, because flipping it into a tighter one
 * hides more of it, not less.
 */
export interface Band { top: number; bottom: number; }

const GAP = 6;
const EDGE = 8;

export function opensUp(anchor: Band, menuHeight: number, visible: Band): boolean {
  const wanted = menuHeight + GAP + EDGE;
  const below = visible.bottom - anchor.bottom;
  const above = anchor.top - visible.top;
  return below < wanted && above > below;
}

/**
 * The band of the screen an element can actually be seen in: the visual
 * viewport, cut down to the nearest box that scrolls it.
 *
 * The visual viewport rather than window.innerHeight because on iOS the
 * keyboard shrinks only the former, and room behind the keyboard is not room.
 * The scroller because the article reader's ends short of the window - under a
 * toolbar, over a dock - and a menu past its edge is clipped, not overlaid.
 */
export function visibleBand(el: Element): Band {
  const vv = window.visualViewport;
  let top = vv ? vv.offsetTop : 0;
  let bottom = vv ? vv.offsetTop + vv.height : window.innerHeight;
  for (let p = el.parentElement; p && p !== document.body; p = p.parentElement) {
    if (!/auto|scroll/.test(getComputedStyle(p).overflowY)) continue;
    const r = p.getBoundingClientRect();
    top = Math.max(top, r.top);
    bottom = Math.min(bottom, r.bottom);
    break;
  }
  return { top, bottom };
}
