import { describe, expect, it } from 'vitest';
import { NOTE_SHORTCUTS, keyLabel } from '@/lib/notes-shortcuts';
import en from '@/messages/en/notes.json';
import es from '@/messages/es/notes.json';
import pt from '@/messages/pt/notes.json';

describe('notes: hoja de atajos', () => {
  const ids = NOTE_SHORTCUTS.flatMap((g) => g.items.map((i) => i.id));

  it('los ids no se repiten y cada atajo tiene teclas', () => {
    expect(new Set(ids).size).toBe(ids.length);
    for (const g of NOTE_SHORTCUTS) for (const it of g.items) expect(it.keys.every((c) => c.length > 0)).toBe(true);
  });

  it.each([
    ['en', en],
    ['es', es],
    ['pt', pt],
  ] as const)('%s tiene el texto de cada grupo y atajo', (_l, msgs) => {
    const s = msgs.shortcuts as { groups: Record<string, string>; items: Record<string, string> };
    for (const g of NOTE_SHORTCUTS) expect(s.groups[g.id], g.id).toBeTruthy();
    for (const id of ids) expect(s.items[id], id).toBeTruthy();
  });

  it('keyLabel usa ⌘ en Mac y Ctrl en el resto', () => {
    expect(keyLabel('mod', true)).toBe('⌘');
    expect(keyLabel('mod', false)).toBe('Ctrl');
    expect(keyLabel('K', true)).toBe('K');
  });
});
