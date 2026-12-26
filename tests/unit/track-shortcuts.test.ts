import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { MARK_CHORDS, shortcutFor } from '@/components/track/trackCommands';
import { TRACK_SHORTCUTS, filterTrackShortcuts, trackKeyLabel, type TrackShortcut } from '@/lib/track-shortcuts';

const all = TRACK_SHORTCUTS.flatMap((g) => g.items);
const byId = (id: string): TrackShortcut => {
  const it = all.find((x) => x.id === id);
  if (!it) throw new Error(`falta ${id}`);
  return it;
};

/** El evento de teclado que arma la primera combinación de un atajo. */
function eventFor(keys: string[]) {
  const mod = keys.includes('mod');
  const shift = keys.includes('Shift');
  const main = keys.filter((k) => k !== 'mod' && k !== 'Shift').at(-1) ?? '';
  const code = /^[A-Z]$/.test(main) ? `Key${main}` : main === '.' ? 'Period' : main === ',' ? 'Comma' : main === 'Backspace' ? 'Backspace' : '';
  const key = main === 'Backspace' ? 'Backspace' : main.toLowerCase();
  return { key, code, metaKey: mod, ctrlKey: false, shiftKey: shift, altKey: false };
}

// Lo que cada fila de la hoja promete, contra lo que hace shortcutFor.
const EXPECTED: Record<string, ReturnType<typeof shortcutFor>> = {
  status: { page: 'status' },
  priority: { page: 'priority' },
  assignee: { page: 'assignee' },
  assignMe: { run: 'assign-me' },
  labels: { page: 'labels' },
  removeLabels: { page: 'remove-labels' },
  estimate: { page: 'estimate' },
  dueDate: { page: 'due' },
  clearDueDate: { run: 'due:clear' },
  cycle: { page: 'cycle' },
  project: { page: 'project' },
  subscribe: { run: 'subscribe' },
  moveTeam: { page: 'move-team' },
  parent: { page: 'parent' },
  subIssue: { run: 'sub-issue' },
  rename: { run: 'rename' },
  delete: { run: 'delete' },
  copyId: { run: 'copy-id' },
  copyBranch: { run: 'copy-branch' },
  copyLink: { run: 'copy-link' },
};

describe('hoja de atajos de Track', () => {
  it('cada atajo de propiedad, relación o copia de la hoja hace lo que dice', () => {
    for (const [id, expected] of Object.entries(EXPECTED)) {
      expect(shortcutFor(eventFor(byId(id).keys[0])), id).toEqual(expected);
    }
  });

  it('las secuencias M + tecla coinciden con MARK_CHORDS', () => {
    const chords = { duplicate: 'duplicate', blockedBy: 'relate-blocked', blocks: 'relate-blocks', related: 'relate-related' } as const;
    for (const [id, page] of Object.entries(chords)) {
      const it = byId(id);
      expect(it.keys).toEqual([['M']]);
      expect(MARK_CHORDS[it.then![0].toLowerCase()], id).toBe(page);
    }
  });

  it('las secuencias G + tecla están en GO_TARGETS', () => {
    const src = readFileSync(join(process.cwd(), 'components/track/TrackShortcuts.tsx'), 'utf8');
    const block = /GO_TARGETS[^{]*\{([^}]*)\}/.exec(src)?.[1] ?? '';
    const keys = [...block.matchAll(/^\s*([a-z]):/gm)].map((m) => m[1]);
    const sheet = TRACK_SHORTCUTS.find((g) => g.id === 'navigation')!.items.map((i) => i.then![0].toLowerCase());
    expect(sheet.sort()).toEqual(keys.sort());
  });

  it('cada atajo tiene su texto y cada grupo su título en en, es y pt', () => {
    for (const loc of ['en', 'es', 'pt']) {
      const msgs = JSON.parse(readFileSync(join(process.cwd(), `messages/${loc}/track.json`), 'utf8')).shortcutsHelp;
      for (const g of TRACK_SHORTCUTS) {
        expect(msgs.groups[g.id], `${loc} grupo ${g.id}`).toBeTruthy();
        for (const it of g.items) expect(msgs.items[it.id], `${loc} ${it.id}`).toBeTruthy();
      }
    }
  });

  it('ids sin repetir', () => {
    expect(new Set(all.map((i) => i.id)).size).toBe(all.length);
  });

  it('filtra por texto, por grupo y por tecla exacta, sin acentos', () => {
    const label = (id: string) => ({ status: 'Cambiar estado', priority: 'Cambiar prioridad', copyId: 'Copiar el ID' })[id] ?? id;
    const group = (id: string) => ({ copy: 'Copiar', navigation: 'Navegación' })[id] ?? id;
    const ids = (q: string) => filterTrackShortcuts(TRACK_SHORTCUTS, q, label, group).flatMap((g) => g.items.map((i) => i.id));
    expect(ids('')).toHaveLength(all.length);
    expect(ids('estado')).toEqual(['status']);
    expect(ids('NAVEGACION')).toEqual(TRACK_SHORTCUTS.find((g) => g.id === 'navigation')!.items.map((i) => i.id));
    expect(ids('s')).toContain('status');
    expect(ids('zzz')).toEqual([]);
  });

  it('muestra ⌘ y ⇧ en Mac y Ctrl y Shift en el resto', () => {
    expect(trackKeyLabel('mod', true)).toBe('⌘');
    expect(trackKeyLabel('mod', false)).toBe('Ctrl');
    expect(trackKeyLabel('Shift', true)).toBe('⇧');
    expect(trackKeyLabel('Shift', false)).toBe('Shift');
    expect(trackKeyLabel('K', true)).toBe('K');
  });
});
