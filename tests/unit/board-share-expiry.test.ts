import { describe, expect, it } from 'vitest';
import { isShareExpired, shareExpiresAt, shareExpiryChoice, SHARE_EXPIRY_DAYS } from '@/lib/board-share-expiry';
import { boardShareSchema } from '@/lib/boards-schema';

const NOW = Date.parse('2026-12-31T12:00:00.000Z');
const DAY = 86_400_000;

describe('board share link expiry', () => {
  it('computes the expiry for the offered periods only', () => {
    expect(shareExpiresAt(7, NOW)).toBe(new Date(NOW + 7 * DAY).toISOString());
    expect(shareExpiresAt(null, NOW)).toBeNull();
    expect(shareExpiresAt(undefined, NOW)).toBeNull();
    expect(shareExpiresAt(3, NOW)).toBeNull();
  });

  it('treats a missing or unreadable date as never expiring', () => {
    expect(isShareExpired(null, NOW)).toBe(false);
    expect(isShareExpired('not a date', NOW)).toBe(false);
  });

  it('expires at the exact moment', () => {
    expect(isShareExpired(new Date(NOW + 1).toISOString(), NOW)).toBe(false);
    expect(isShareExpired(new Date(NOW).toISOString(), NOW)).toBe(true);
    expect(isShareExpired(new Date(NOW - DAY).toISOString(), NOW)).toBe(true);
  });

  it('maps a stored date back to a selector value', () => {
    expect(shareExpiryChoice(null, NOW)).toBe('never');
    expect(shareExpiryChoice(shareExpiresAt(1, NOW), NOW)).toBe('1');
    expect(shareExpiryChoice(shareExpiresAt(7, NOW), NOW)).toBe('7');
    expect(shareExpiryChoice(shareExpiresAt(30, NOW), NOW)).toBe('30');
    expect(shareExpiryChoice(new Date(NOW - 1000).toISOString(), NOW)).toBe('');
    expect(SHARE_EXPIRY_DAYS).toEqual([1, 7, 30]);
  });

  it('validates the request body', () => {
    expect(boardShareSchema.safeParse({ shared: true }).success).toBe(true);
    expect(boardShareSchema.safeParse({ shared: true, expires_in_days: null }).success).toBe(true);
    expect(boardShareSchema.safeParse({ shared: true, expires_in_days: 7 }).success).toBe(true);
    expect(boardShareSchema.safeParse({ shared: true, expires_in_days: 5 }).success).toBe(false);
  });
});
