import { describe, expect, it } from 'vitest';
import { passesToApp } from '@/lib/crew/term-keys';

const key = (k: string, mods: Partial<{ metaKey: boolean; ctrlKey: boolean; altKey: boolean; shiftKey: boolean }> = {}) => ({
  key: k,
  metaKey: false,
  ctrlKey: false,
  altKey: false,
  shiftKey: false,
  ...mods,
});

describe('passesToApp', () => {
  it('lets Cmd+K and Ctrl+K through to the search', () => {
    expect(passesToApp(key('k', { metaKey: true }))).toBe(true);
    expect(passesToApp(key('k', { ctrlKey: true }))).toBe(true);
    expect(passesToApp(key('K', { ctrlKey: true }))).toBe(true);
  });

  it('keeps everything else in the terminal', () => {
    expect(passesToApp(key('k'))).toBe(false);
    expect(passesToApp(key('c', { ctrlKey: true }))).toBe(false);
    expect(passesToApp(key('k', { ctrlKey: true, shiftKey: true }))).toBe(false);
    expect(passesToApp(key('k', { ctrlKey: true, altKey: true }))).toBe(false);
  });
});
