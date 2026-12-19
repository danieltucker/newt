import { describe, it, expect, vi, afterEach } from 'vitest';
import { shareOrCopy } from './share';

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('shareOrCopy', () => {
  it('uses the system sheet when there is one, and reports it', async () => {
    const share = vi.fn().mockResolvedValue(undefined);
    vi.stubGlobal('navigator', { share });
    const writeText = vi.fn();
    Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true });

    expect(await shareOrCopy('A piece', 'https://e/x')).toBe('shared');
    expect(share).toHaveBeenCalledWith({ title: 'A piece', url: 'https://e/x' });
    expect(writeText).not.toHaveBeenCalled();
  });

  it('treats a dismissed sheet as a no - never copies behind the refusal', async () => {
    vi.stubGlobal('navigator', {
      share: vi.fn().mockRejectedValue(Object.assign(new Error('dismissed'), { name: 'AbortError' })),
    });
    const writeText = vi.fn();
    Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true });

    expect(await shareOrCopy('A piece', 'https://e/x')).toBe('failed');
    expect(writeText).not.toHaveBeenCalled();
  });

  it('falls back to the clipboard where there is no sheet, and says so', async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    vi.stubGlobal('navigator', { clipboard: { writeText } });

    expect(await shareOrCopy('A piece', 'https://e/x')).toBe('copied');
    expect(writeText).toHaveBeenCalledWith('https://e/x');
  });

  it('reports failure when even the clipboard refuses', async () => {
    vi.stubGlobal('navigator', {
      clipboard: { writeText: vi.fn().mockRejectedValue(new Error('denied')) },
    });
    expect(await shareOrCopy('A piece', 'https://e/x')).toBe('failed');
  });
});