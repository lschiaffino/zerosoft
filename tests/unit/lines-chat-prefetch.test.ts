import { describe, expect, it, vi } from 'vitest';
import { chatPrefetchAge, chatRowPrefetch, forgetChatPrefetch, prefetchChat } from '@/components/groups/chat-prefetch';
import { INTENT_DWELL_MS, INTENT_FRESH_MS } from '@/lib/intent-prefetch';

describe('chat prefetch (Lines)', () => {
  it('precarga una vez mientras la precarga sirve', () => {
    const router = { prefetch: vi.fn() };
    prefetchChat(router, 'c1', '/app/lines/inbox/c1', 1000);
    prefetchChat(router, 'c1', '/app/lines/inbox/c1', 1000 + INTENT_FRESH_MS - 1);
    expect(router.prefetch).toHaveBeenCalledTimes(1);
    expect(router.prefetch).toHaveBeenCalledWith('/app/lines/inbox/c1', { kind: 'full' });
    prefetchChat(router, 'c1', '/app/lines/inbox/c1', 1000 + INTENT_FRESH_MS);
    expect(router.prefetch).toHaveBeenCalledTimes(2);
  });

  it('dice la edad de la precarga vigente', () => {
    const router = { prefetch: vi.fn() };
    prefetchChat(router, 'c2', '/x', 5000);
    expect(chatPrefetchAge('c2', 6500)).toBe(1500);
    expect(chatPrefetchAge('c2', 5000 + INTENT_FRESH_MS)).toBeNull();
    expect(chatPrefetchAge('otro', 6500)).toBeNull();
    forgetChatPrefetch('c2');
    expect(chatPrefetchAge('c2', 6500)).toBeNull();
  });

  it('la fila precarga con el puntero quieto o al apretar, no al pasar de largo ni con el dedo', () => {
    vi.useFakeTimers();
    try {
      const router = { prefetch: vi.fn() };
      const h = chatRowPrefetch(router, 'c3', '/app/lines/inbox/c3');
      h.onPointerEnter({ pointerType: 'mouse' });
      h.onPointerLeave();
      vi.advanceTimersByTime(INTENT_DWELL_MS + 10);
      expect(router.prefetch).not.toHaveBeenCalled();
      h.onPointerEnter({ pointerType: 'touch' });
      vi.advanceTimersByTime(INTENT_DWELL_MS + 10);
      expect(router.prefetch).not.toHaveBeenCalled();
      h.onPointerEnter({ pointerType: 'mouse' });
      vi.advanceTimersByTime(INTENT_DWELL_MS + 10);
      expect(router.prefetch).toHaveBeenCalledTimes(1);
      const t = chatRowPrefetch(router, 'c4', '/app/lines/inbox/c4');
      t.onPointerDown({ pointerType: 'touch' });
      expect(router.prefetch).toHaveBeenCalledTimes(1);
      t.onPointerDown({ pointerType: 'mouse' });
      expect(router.prefetch).toHaveBeenCalledTimes(2);
    } finally {
      vi.useRealTimers();
    }
  });
});
