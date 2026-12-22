import { describe, it, expect } from 'vitest';
import { opensUp } from './menuSide';

const screen = { top: 60, bottom: 800 };

describe('opensUp', () => {
  it('opens down when there is room', () => {
    expect(opensUp({ top: 300, bottom: 320 }, 120, screen)).toBe(false);
  });

  it('opens up at the foot of the screen', () => {
    expect(opensUp({ top: 740, bottom: 760 }, 120, screen)).toBe(true);
  });

  it('counts the gap and the edge, not just the menu', () => {
    expect(opensUp({ top: 646, bottom: 666 }, 120, screen)).toBe(false);
    expect(opensUp({ top: 647, bottom: 667 }, 120, screen)).toBe(true);
  });

  it('treats the room behind a keyboard as no room', () => {
    const anchor = { top: 400, bottom: 432 };
    expect(opensUp(anchor, 200, screen)).toBe(false);
    expect(opensUp(anchor, 200, { top: 60, bottom: 460 })).toBe(true);
  });

  it('takes the roomier side when it fits neither', () => {
    expect(opensUp({ top: 100, bottom: 120 }, 300, { top: 60, bottom: 300 })).toBe(false);
    expect(opensUp({ top: 240, bottom: 260 }, 300, { top: 60, bottom: 300 })).toBe(true);
  });
});
