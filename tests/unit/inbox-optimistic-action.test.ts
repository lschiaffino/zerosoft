import { describe, expect, it } from 'vitest';
import { optimisticThread } from '@/lib/inbox/optimistic-action';
import type { ThreadDto } from '@/lib/inbox/types';

const base = { id: 't1', pinned: false, favorite: false, vip: false, unread: 3 } as ThreadDto;

describe('optimisticThread', () => {
  it('adelanta fijar, favorito, VIP y leído en la fila', () => {
    expect(optimisticThread(base, { action: 'pin' })?.pinned).toBe(true);
    expect(optimisticThread({ ...base, pinned: true }, { action: 'unpin' })?.pinned).toBe(false);
    expect(optimisticThread(base, { action: 'favorite' })?.favorite).toBe(true);
    expect(optimisticThread(base, { action: 'vip' })?.vip).toBe(true);
    expect(optimisticThread(base, { action: 'read' })?.unread).toBe(0);
    expect(optimisticThread(base, { action: 'unread' })?.unread).toBe(3);
    expect(optimisticThread({ ...base, unread: 0 }, { action: 'unread' })?.unread).toBe(1);
  });

  it('no adelanta lo que decide el servidor', () => {
    expect(optimisticThread(base, { action: 'snooze', until: '2030-01-01T00:00:00Z' })).toBeNull();
    expect(optimisticThread(base, { action: 'addFolder', folderId: 'f' })).toBeNull();
    expect(optimisticThread(base, { action: 'mute', until: null })).toBeNull();
  });

  it('no toca el original', () => {
    optimisticThread(base, { action: 'pin' });
    expect(base.pinned).toBe(false);
  });
});
