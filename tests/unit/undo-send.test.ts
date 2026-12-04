import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { heldSends, holdSend, leaveHeldSends, releaseHeldSend, subscribeHeld, undoHeldSend, undoSendMs } from '@/lib/undo-send';
import { DEFAULT_DISPLAY, cleanDisplay, patchDisplay } from '@/lib/chat-display';

describe('undo send', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it('is off by default and keeps only the allowed values', () => {
    expect(DEFAULT_DISPLAY.undoSend).toBe('off');
    expect(undoSendMs('off')).toBe(0);
    expect(undoSendMs('10')).toBe(10_000);
    expect(cleanDisplay({ undoSend: '7' }).undoSend).toBe('off');
    expect(patchDisplay(DEFAULT_DISPLAY, { undoSend: '20' }).undoSend).toBe('20');
  });

  it('sends right away when the setting is off', async () => {
    await expect(holdSend('a', 'lines:1', 0)).resolves.toBe(true);
    expect(heldSends()).toHaveLength(0);
  });

  it('waits the time, then sends', async () => {
    const p = holdSend('b', 'lines:1', 5000);
    expect(heldSends('lines:1').map((h) => h.id)).toEqual(['b']);
    expect(heldSends('lines:2')).toHaveLength(0);
    vi.advanceTimersByTime(4999);
    expect(heldSends()).toHaveLength(1);
    vi.advanceTimersByTime(1);
    await expect(p).resolves.toBe(true);
    expect(heldSends()).toHaveLength(0);
  });

  it('undo stops it and send now skips the wait', async () => {
    const seen: number[] = [];
    const stop = subscribeHeld(() => seen.push(heldSends().length));
    const a = holdSend('c', 'inbox:1', 10_000);
    const b = holdSend('d', 'inbox:1', 10_000);
    expect(undoHeldSend('c')).toBe(true);
    expect(undoHeldSend('c')).toBe(false);
    expect(releaseHeldSend('d')).toBe(true);
    await expect(a).resolves.toBe(false);
    await expect(b).resolves.toBe(true);
    vi.advanceTimersByTime(20_000);
    expect(heldSends()).toHaveLength(0);
    expect(seen).toEqual([1, 2, 1, 0]);
    stop();
  });

  it('leaving the page saves what waits, without sending or dropping it', async () => {
    const saved: string[] = [];
    const p = holdSend('e', 'inbox:2', 10_000, Date.now(), () => saved.push('e'));
    const q = holdSend('f', 'inbox:2', 10_000, Date.now(), () => {
      throw new Error('boom');
    });
    const r = holdSend('g', 'inbox:3', 10_000);
    leaveHeldSends();
    expect(saved).toEqual(['e']);
    expect(heldSends()).toHaveLength(3);
    // Si la página vuelve, cada uno sigue a su hora.
    vi.advanceTimersByTime(10_000);
    await expect(Promise.all([p, q, r])).resolves.toEqual([true, true, true]);
    leaveHeldSends();
    expect(saved).toEqual(['e']);
  });
});
