/**
 * Bare-letter shortcuts must not fire while the user is typing - otherwise "n"
 * in a note or the search box would fling overlays open mid-sentence. Shared
 * by every surface that listens for plain keys: the shell's console shortcut
 * and the feed's Reader-mode j/k/s/o all answer to it.
 */
export function isTypingTarget(target: EventTarget | null): boolean {
  const el = target as HTMLElement | null;
  if (!el || typeof el.tagName !== 'string') return false;
  return el.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName);
}