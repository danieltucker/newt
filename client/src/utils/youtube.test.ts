// @vitest-environment happy-dom
import { describe, it, expect } from 'vitest';
import { mountYouTubePlayers, youTubeVideo } from './youtube';
import { buildEmbedHtml } from './noteEmbed';

const ID = 'dQw4w9WgXcQ';

describe('youTubeVideo', () => {
  it.each([
    [`https://www.youtube.com/watch?v=${ID}`],
    [`https://youtube.com/watch?list=PL1&v=${ID}`],
    [`https://m.youtube.com/watch?v=${ID}`],
    [`https://youtu.be/${ID}?si=abc`],
    [`https://www.youtube.com/live/${ID}`],
    [`https://www.youtube.com/embed/${ID}`],
  ])('finds the video in %s', url => {
    expect(youTubeVideo(url)).toEqual({ id: ID, start: 0, vertical: false });
  });

  it('knows a Short is upright', () => {
    expect(youTubeVideo(`https://www.youtube.com/shorts/${ID}`)?.vertical).toBe(true);
  });

  it.each([['90', 90], ['90s', 90], ['1m30s', 90], ['1h2m3s', 3723], ['soon', 0]])('reads t=%s', (t, want) => {
    expect(youTubeVideo(`https://youtu.be/${ID}?t=${t}`)?.start).toBe(want);
  });

  it.each([
    ['https://www.youtube.com/@channel'],
    ['https://www.youtube.com/playlist?list=PL1'],
    [`https://notyoutube.com/watch?v=${ID}`],
    [`https://youtube.com.evil.example/watch?v=${ID}`],
    [`javascript:alert("youtube.com/watch?v=${ID}")`],
    ['https://youtu.be/"><script>x'],
    [''],
  ])('refuses %s', url => {
    expect(youTubeVideo(url)).toBeNull();
  });
});

describe('mountYouTubePlayers', () => {
  function mount(html: string) {
    const root = document.createElement('div');
    root.innerHTML = html;
    mountYouTubePlayers(root);
    return root;
  }
  const card = (variant: 'link' | 'small' | 'large') => buildEmbedHtml(
    { kind: 'page', href: `https://youtu.be/${ID}`, url: `https://youtu.be/${ID}`, title: 'A video', source: 'youtu.be' }, variant);

  it('plays a card, and keeps its link', () => {
    const root = mount(`<p>${card('small')}</p>`);
    expect(root.querySelectorAll('.yt-player')).toHaveLength(1);
    expect(root.querySelector('.yt-play')?.getAttribute('aria-label')).toBe('Play video: A video');
    expect(root.querySelector('.note-embed-a')).not.toBeNull();
  });

  it('plays a bare link on its own line, but leaves one inside a sentence', () => {
    const url = `https://youtu.be/${ID}`;
    expect(mount(`<p><a href="${url}">${url}</a></p>`).querySelector('.yt-player')).not.toBeNull();
    expect(mount(`<p>As <a href="${url}">she says</a>, no.</p>`).querySelector('.yt-player')).toBeNull();
    expect(mount(`<p>See ${card('link')} for more</p>`).querySelector('.yt-player')).toBeNull();
  });

  it('does not stack players when run twice', () => {
    const url = `https://youtu.be/${ID}`;
    const root = mount(`<p>${card('large')}</p><p><a href="${url}">${url}</a></p>`);
    mountYouTubePlayers(root);
    expect(root.querySelectorAll('.yt-player')).toHaveLength(2);
  });

  it('loads nothing but a still until it is pressed', () => {
    const root = mount(`<p><a href="https://youtu.be/${ID}?t=90">x</a></p>`);
    expect(root.querySelector('iframe')).toBeNull();
    root.querySelector<HTMLButtonElement>('.yt-play')!.click();
    const src = root.querySelector('iframe')!.getAttribute('src')!;
    expect(src).toContain(`https://www.youtube-nocookie.com/embed/${ID}?`);
    expect(src).toContain('start=90');
  });
});
