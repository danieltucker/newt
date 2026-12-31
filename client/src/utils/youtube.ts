/**
 * YouTube links, played where they stand.
 *
 * A link to a video used to render as whatever the page said about itself,
 * which for YouTube asked by a server is the company's logo. Here it becomes the
 * video: its own still with a play button, and the player once that is pressed.
 *
 * Decided when a body is *read*, never when it is written. The stored markup
 * stays a link or a reference card - the server's allowlist refuses iframes, and
 * should - so every post and comment already written gets this, a feed reader
 * still gets a link, and nothing about a video can go stale in the database.
 *
 * Nothing loads from YouTube but a still image until somebody presses play, and
 * then it is the no-cookie player.
 */

import { EMBED_CLASS } from './noteEmbed';

const HOSTS = new Set(['youtube.com', 'youtube-nocookie.com', 'youtu.be', 'music.youtube.com', 'm.youtube.com']);
const ID = /^[\w-]{11}$/;

export const PLAYER_CLASS = 'yt-player';

export interface YouTubeVideo {
  id: string;
  /** Seconds in, from `t=` or `start=`. */
  start: number;
  /** A Short is upright. */
  vertical: boolean;
}

/** "90", "90s" or "1h2m3s", in seconds. */
function seconds(raw: string | null): number {
  if (!raw) return 0;
  if (/^\d+s?$/.test(raw)) return parseInt(raw, 10);
  const m = raw.match(/^(?:(\d+)h)?(?:(\d+)m)?(?:(\d+)s)?$/);
  return m ? Number(m[1] ?? 0) * 3600 + Number(m[2] ?? 0) * 60 + Number(m[3] ?? 0) : 0;
}

/** The video a URL points at, or null - a channel or a playlist is not one. */
export function youTubeVideo(url: string | null | undefined): YouTubeVideo | null {
  let u: URL;
  try { u = new URL((url ?? '').trim()); } catch { return null; }
  if (u.protocol !== 'https:' && u.protocol !== 'http:') return null;
  const host = u.hostname.toLowerCase().replace(/^www\./, '');
  if (!HOSTS.has(host)) return null;
  const [first, second] = u.pathname.split('/').filter(Boolean);
  const id = host === 'youtu.be' ? first
    : first === 'watch' ? u.searchParams.get('v')
    : ['shorts', 'live', 'embed', 'v'].includes(first) ? second
    : null;
  if (!id || !ID.test(id)) return null;
  return { id, start: seconds(u.searchParams.get('t') ?? u.searchParams.get('start')), vertical: first === 'shorts' };
}

/** The video's own still. This size exists for every video; the larger may not. */
export function youTubeStill(id: string): string {
  return `https://i.ytimg.com/vi/${id}/hqdefault.jpg`;
}

/** The still with a play button on it, which swaps itself for the player. */
export function createYouTubePlayer(video: YouTubeVideo, title: string): HTMLElement {
  const box = document.createElement('span');
  box.className = PLAYER_CLASS;
  if (video.vertical) box.dataset.vertical = '';

  const play = document.createElement('button');
  play.type = 'button';
  play.className = 'yt-play';
  play.setAttribute('aria-label', title ? `Play video: ${title}` : 'Play video');
  play.style.backgroundImage = `url("${youTubeStill(video.id)}")`;
  play.innerHTML = '<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M8 5.5v13l11-6.5z"/></svg>';
  play.addEventListener('click', e => {
    e.preventDefault();
    e.stopPropagation();
    const frame = document.createElement('iframe');
    const params = new URLSearchParams({ autoplay: '1', playsinline: '1', rel: '0' });
    if (video.start) params.set('start', String(video.start));
    frame.src = `https://www.youtube-nocookie.com/embed/${video.id}?${params}`;
    frame.title = title || 'YouTube video';
    frame.allow = 'autoplay; encrypted-media; picture-in-picture; fullscreen';
    frame.allowFullscreen = true;
    // YouTube refuses to play for a page that won't say where it is.
    frame.referrerPolicy = 'strict-origin-when-cross-origin';
    box.replaceChildren(frame);
    frame.focus();
  });
  box.append(play);
  return box;
}

/** Whether a link is the only thing in its paragraph, rather than part of one. */
function standsAlone(el: Element): boolean {
  const block = el.closest('p, div, li, td, blockquote');
  if (!block) return true;
  return (block.textContent ?? '').trim() === (el.textContent ?? '').trim() && !block.querySelector('img:not(.note-embed img)');
}

/**
 * Put a player over every YouTube link under `root` that is there to be watched:
 * a reference card at either card size, or a link standing in a paragraph of its
 * own. A link inside a sentence is a citation and stays one. The link itself is
 * kept, as the caption and the way to the video's own page.
 *
 * Safe to run again over the same body.
 */
export function mountYouTubePlayers(root: ParentNode): void {
  root.querySelectorAll<HTMLElement>(`.${EMBED_CLASS}`).forEach(card => {
    const video = youTubeVideo(card.dataset.url || card.dataset.href);
    if (!video || card.querySelector(`.${PLAYER_CLASS}`)) return;
    if (card.dataset.variant === 'link' && !standsAlone(card)) return;
    card.classList.add('yt-card');
    card.prepend(createYouTubePlayer(video, card.dataset.title ?? ''));
  });
  root.querySelectorAll('a').forEach(a => {
    if (a.closest(`.${EMBED_CLASS}`) || a.previousElementSibling?.classList.contains(PLAYER_CLASS)) return;
    const video = youTubeVideo(a.href);
    if (!video || !standsAlone(a)) return;
    const text = (a.textContent ?? '').trim();
    a.classList.add('yt-caption');
    a.before(createYouTubePlayer(video, /^https?:/i.test(text) ? '' : text));
  });
}
