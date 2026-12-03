import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { WA_SHORTCUT_KEYS, waShortcutOf } from '@/components/groups/wa/wa-shortcuts';

type Key = Parameters<typeof waShortcutOf>[0];
const key = (code: string, mods: Partial<Key> = {}, altGraph = false): Key => ({
  ctrlKey: false,
  altKey: false,
  metaKey: false,
  shiftKey: false,
  code,
  getModifierState: (k: string) => altGraph && k === 'AltGraph',
  ...mods,
});
const ctrlAlt = { ctrlKey: true, altKey: true };
const ctrlAltShift = { ctrlKey: true, altKey: true, shiftKey: true };

describe('WhatsApp Web shortcuts (Lines and Inbox)', () => {
  it('maps the Ctrl+Alt+Shift combos to chat actions', () => {
    expect(waShortcutOf(key('KeyU', ctrlAltShift))).toBe('unread');
    expect(waShortcutOf(key('KeyM', ctrlAltShift))).toBe('mute');
    expect(waShortcutOf(key('KeyE', ctrlAltShift))).toBe('archive');
    expect(waShortcutOf(key('KeyP', ctrlAltShift))).toBe('pin');
    expect(waShortcutOf(key('KeyF', ctrlAltShift))).toBe('searchChat');
    expect(waShortcutOf(key('Tab', ctrlAltShift))).toBe('prevChat');
  });

  it('maps the Ctrl+Alt combos to list actions', () => {
    expect(waShortcutOf(key('Slash', ctrlAlt))).toBe('search');
    expect(waShortcutOf(key('KeyN', ctrlAlt))).toBe('newChat');
    expect(waShortcutOf(key('Tab', ctrlAlt))).toBe('nextChat');
  });

  it('takes Cmd+Ctrl on a Mac too', () => {
    expect(waShortcutOf(key('KeyU', { metaKey: true, ctrlKey: true, shiftKey: true }))).toBe('unread');
    expect(waShortcutOf(key('KeyN', { metaKey: true, ctrlKey: true }))).toBe('newChat');
  });

  it('ignores plain keys, single modifiers, Ctrl+Alt+Cmd and AltGr', () => {
    expect(waShortcutOf(key('KeyU'))).toBeNull();
    expect(waShortcutOf(key('KeyU', { shiftKey: true }))).toBeNull();
    expect(waShortcutOf(key('KeyU', { ctrlKey: true, shiftKey: true }))).toBeNull();
    expect(waShortcutOf(key('KeyU', { altKey: true, shiftKey: true }))).toBeNull();
    expect(waShortcutOf(key('KeyU', { ...ctrlAltShift, metaKey: true }))).toBeNull();
    // AltGr+E escribe € en muchos teclados: el navegador lo manda como Ctrl+Alt.
    expect(waShortcutOf(key('KeyN', ctrlAlt, true))).toBeNull();
    expect(waShortcutOf(key('KeyU', ctrlAlt))).toBeNull();
    expect(waShortcutOf(key('KeyZ', ctrlAltShift))).toBeNull();
  });

  it('has a label for every shortcut in en, es and pt', () => {
    for (const locale of ['en', 'es', 'pt']) {
      const m = JSON.parse(readFileSync(`messages/${locale}/groups.json`, 'utf8')).wa.shortcuts;
      expect(m.title, locale).toBeTruthy();
      expect(m.mac, locale).toBeTruthy();
      for (const s of WA_SHORTCUT_KEYS) expect(m[s.id], `${locale} ${s.id}`).toBeTruthy();
    }
  });
});
