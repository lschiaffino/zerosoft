import { describe, expect, it } from 'vitest';
import { idleExpired, idleMs, lockCookieString, lockedAtLoad, parseLockCookie, readLockCookie, SCREEN_LOCK_COOKIE } from '@/components/chat-lock/screen-lock-core';
import { DEFAULT_DISPLAY, cleanDisplay, isDefaultDisplay, resetDisplay } from '@/lib/chat-display';
import { waShortcutOf } from '@/components/groups/wa/wa-shortcuts';

describe('screen lock setting', () => {
  it('is off by default and keeps only known values', () => {
    expect(DEFAULT_DISPLAY.screenLock).toBe('off');
    expect(cleanDisplay({ screenLock: '15' }).screenLock).toBe('15');
    expect(cleanDisplay({ screenLock: '5' }).screenLock).toBe('off');
    expect(cleanDisplay({ screenLock: 15 }).screenLock).toBe('off');
  });

  it('is not part of the display reset', () => {
    const d = cleanDisplay({ screenLock: '60', textSize: 'large' });
    expect(isDefaultDisplay(cleanDisplay({ screenLock: '60' }))).toBe(true);
    expect(resetDisplay(d)).toEqual({ ...DEFAULT_DISPLAY, screenLock: '60' });
  });
});

describe('idle time', () => {
  const now = 10_000_000;
  it('maps minutes to milliseconds', () => {
    expect(idleMs('off')).toBeNull();
    expect(idleMs('1')).toBe(60_000);
    expect(idleMs('60')).toBe(3_600_000);
  });

  it('expires only after the chosen minutes', () => {
    expect(idleExpired(now - 59_000, now, '1')).toBe(false);
    expect(idleExpired(now - 60_000, now, '1')).toBe(true);
    expect(idleExpired(now - 3_600_000, now, 'off')).toBe(false);
  });

  it('does not lock without a mark or with one from the future', () => {
    expect(idleExpired(null, now, '1')).toBe(false);
    expect(idleExpired(now + 5_000, now, '1')).toBe(false);
    expect(idleExpired(0, now, '1')).toBe(false);
  });
});

describe('lock cookie', () => {
  it('reads locked and the last use', () => {
    expect(parseLockCookie('L')).toEqual({ locked: true });
    expect(parseLockCookie('123')).toEqual({ locked: false, at: 123 });
    expect(parseLockCookie('x')).toEqual({ locked: false, at: null });
    expect(parseLockCookie(undefined)).toEqual({ locked: false, at: null });
  });

  it('decides the first paint on the server', () => {
    const now = 50_000_000;
    expect(lockedAtLoad('L', '15', now)).toBe(true);
    expect(lockedAtLoad('L', 'off', now)).toBe(false);
    expect(lockedAtLoad(String(now - 16 * 60_000), '15', now)).toBe(true);
    expect(lockedAtLoad(String(now - 60_000), '15', now)).toBe(false);
    expect(lockedAtLoad(undefined, '1', now)).toBe(false);
  });

  it('writes and finds the cookie', () => {
    expect(lockCookieString('L', true)).toMatch(new RegExp(`^${SCREEN_LOCK_COOKIE}=L; Path=/; Max-Age=\\d+; SameSite=Lax; Secure$`));
    expect(lockCookieString(1234.7, false)).toMatch(new RegExp(`^${SCREEN_LOCK_COOKIE}=1234; `));
    expect(readLockCookie(`a=1; ${SCREEN_LOCK_COOKIE}=L; b=2`)).toBe('L');
    expect(readLockCookie('a=1')).toBeNull();
  });
});

describe('Ctrl+Alt+L', () => {
  const key = (over: Partial<KeyboardEvent>) => ({ ctrlKey: false, altKey: false, metaKey: false, shiftKey: false, code: 'KeyL', ...over });
  it('is the lock shortcut, like WhatsApp Web', () => {
    expect(waShortcutOf(key({ ctrlKey: true, altKey: true }))).toBe('lockApp');
    expect(waShortcutOf(key({ metaKey: true, ctrlKey: true }))).toBe('lockApp');
    expect(waShortcutOf(key({ ctrlKey: true }))).toBeNull();
    expect(waShortcutOf(key({ ctrlKey: true, altKey: true, shiftKey: true }))).toBeNull();
  });
});
