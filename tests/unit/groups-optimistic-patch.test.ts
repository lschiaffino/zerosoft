import { describe, expect, it } from 'vitest';
import { optimisticChatPatch, revertOf } from '@/lib/groups-optimistic-patch';
import type { ChatDto } from '@/lib/groups';

describe('optimisticChatPatch', () => {
  it('adelanta los cambios con resultado conocido', () => {
    expect(optimisticChatPatch({ flagged: false })).toEqual({ flagged: false, awaitingSince: null });
    expect(optimisticChatPatch({ status: 'closed' })).toEqual({ status: 'closed' });
    expect(optimisticChatPatch({ assignedTo: '' })).toEqual({ assignedTo: null });
    expect(optimisticChatPatch({ assignedTo: 'u1' })).toEqual({ assignedTo: 'u1' });
    expect(optimisticChatPatch({ pinned: true, muted: false })).toEqual({ pinned: true, muted: false });
    expect(optimisticChatPatch({ read: true })).toEqual({ unread: 0, markedUnread: false });
    expect(optimisticChatPatch({ read: false })).toEqual({ markedUnread: true });
  });

  it('no adelanta lo que decide el servidor', () => {
    expect(optimisticChatPatch({ labelIds: ['a'] })).toBeNull();
    expect(optimisticChatPatch({ snoozedUntil: '2030-01-01T00:00:00Z' })).toBeNull();
    expect(optimisticChatPatch({ flagged: true })).toBeNull();
    expect(optimisticChatPatch({ status: 'raro' })).toBeNull();
  });

  it('revertOf devuelve los valores de antes', () => {
    const chat = { status: 'open', flagged: true, awaitingSince: '2026-01-01T00:00:00Z' } as ChatDto;
    expect(revertOf(chat, { flagged: false, awaitingSince: null })).toEqual({ flagged: true, awaitingSince: '2026-01-01T00:00:00Z' });
  });
});
