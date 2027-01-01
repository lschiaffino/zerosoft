import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { WA_SHORTCUT_KEYS, voiceSpeedStep, waShortcutOf } from '@/components/groups/wa/wa-shortcuts';
import { nextExpression } from '@/components/groups/wa/useExpressionShortcuts';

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

  it('opens a new group with Ctrl+Alt+Shift+N, as on WhatsApp Web (without Shift it stays new chat)', () => {
    expect(waShortcutOf(key('KeyN', ctrlAltShift))).toBe('newGroup');
    expect(waShortcutOf(key('KeyN', { metaKey: true, ctrlKey: true, shiftKey: true }))).toBe('newGroup');
    expect(waShortcutOf(key('KeyN', ctrlAlt))).toBe('newChat');
    expect(waShortcutOf(key('KeyN', ctrlAltShift, true))).toBeNull();
    expect(WA_SHORTCUT_KEYS.find((s) => s.id === 'newGroup')?.keys).toEqual(['Ctrl', 'Alt', '⇧', 'N']);
  });

  it('opens the emoji, GIF and sticker panels with Ctrl+Alt+E, G and S (Shift+E stays archive)', () => {
    expect(waShortcutOf(key('KeyE', ctrlAlt))).toBe('emoji');
    expect(waShortcutOf(key('KeyG', ctrlAlt))).toBe('gifs');
    expect(waShortcutOf(key('KeyS', ctrlAlt))).toBe('stickers');
    expect(waShortcutOf(key('KeyS', { metaKey: true, ctrlKey: true }))).toBe('stickers');
    expect(waShortcutOf(key('KeyE', ctrlAltShift))).toBe('archive');
    expect(waShortcutOf(key('KeyG', ctrlAltShift))).toBeNull();
    // AltGr+E escribe € en muchos teclados: no abre el panel.
    expect(waShortcutOf(key('KeyE', ctrlAlt, true))).toBeNull();
  });

  it('opens the profile and settings and deletes the chat, as on WhatsApp Web (Shift+P stays pin)', () => {
    expect(waShortcutOf(key('KeyP', ctrlAlt))).toBe('profile');
    expect(waShortcutOf(key('KeyP', ctrlAltShift))).toBe('pin');
    expect(waShortcutOf(key('Comma', ctrlAlt))).toBe('settings');
    expect(waShortcutOf(key('Backspace', ctrlAlt))).toBe('deleteChat');
    expect(waShortcutOf(key('Backspace', { metaKey: true, ctrlKey: true }))).toBe('deleteChat');
    // Ctrl+Backspace (borrar una palabra) y AltGr no son atajos.
    expect(waShortcutOf(key('Backspace', { ctrlKey: true }))).toBeNull();
    expect(waShortcutOf(key('KeyP', ctrlAlt, true))).toBeNull();
    expect(WA_SHORTCUT_KEYS.find((s) => s.id === 'deleteChat')?.keys).toEqual(['Ctrl', 'Alt', '⌫']);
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

  it('Shift+. and Shift+, change the voice message speed, outside text fields', () => {
    const shift = { shiftKey: true };
    expect(voiceSpeedStep(key('Period', shift))).toBe(1);
    expect(voiceSpeedStep(key('Comma', shift))).toBe(-1);
    expect(voiceSpeedStep(key('Period'))).toBe(0);
    expect(voiceSpeedStep(key('Period', { ...shift, ctrlKey: true }))).toBe(0);
    expect(voiceSpeedStep(key('Period', { ...shift, metaKey: true }))).toBe(0);
    expect(voiceSpeedStep(key('KeyP', shift))).toBe(0);
    // En el campo del mensaje Shift+. escribe ">".
    for (const tagName of ['TEXTAREA', 'INPUT', 'SELECT']) {
      expect(voiceSpeedStep({ ...key('Period', shift), target: { tagName } as unknown as EventTarget })).toBe(0);
    }
    expect(voiceSpeedStep({ ...key('Period', shift), target: { tagName: 'DIV', isContentEditable: true } as unknown as EventTarget })).toBe(0);
    expect(voiceSpeedStep({ ...key('Period', shift), target: { tagName: 'BUTTON' } as unknown as EventTarget })).toBe(1);
    expect(WA_SHORTCUT_KEYS.find((s) => s.id === 'voiceFaster')?.keys).toEqual(['⇧', '.']);
    expect(WA_SHORTCUT_KEYS.find((s) => s.id === 'voiceSlower')?.keys).toEqual(['⇧', ',']);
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

describe('the expression panel shortcuts (Lines and Inbox composers)', () => {
  const all = { gifs: true, stickers: true };
  it('opens the panel on the asked tab', () => {
    expect(nextExpression(false, null, 'gifs', all)).toBe('gifs');
    expect(nextExpression(false, null, 'emoji', all)).toBe('emoji');
  });
  it('switches tab when open on another one, and closes when open on the same one', () => {
    expect(nextExpression(true, 'emoji', 'stickers', all)).toBe('stickers');
    expect(nextExpression(true, 'stickers', 'stickers', all)).toBeNull();
  });
  it('does nothing for a tab the field does not have (editing, internal note)', () => {
    const none = { gifs: false, stickers: false };
    expect(nextExpression(false, null, 'gifs', none)).toBeUndefined();
    expect(nextExpression(true, 'emoji', 'stickers', none)).toBeUndefined();
    expect(nextExpression(false, null, 'emoji', none)).toBe('emoji');
  });
});
