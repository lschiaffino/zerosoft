/**
 * Hoja de atajos de Track (como la de Linear, que se abre con ?): qué teclas
 * hay y en qué grupo van. La fuente de verdad del comportamiento sigue en
 * components/track (TrackShortcuts, trackCommands.shortcutFor, MARK_CHORDS,
 * IssueFilters, TrackIssueList); tests/unit/track-shortcuts.test.ts compara
 * esta lista con shortcutFor para que no se desfasen.
 *
 * Cada combinación es una lista de teclas que se aprietan juntas; varias
 * combinaciones en `keys` son alternativas ("o"), y `then` marca una secuencia
 * (G y después I). 'mod' es ⌘ en Mac y Ctrl en el resto.
 * Sin imports de React ni de Node: lo usan el diálogo y los tests.
 */

export type TrackShortcutGroupId = 'general' | 'navigation' | 'list' | 'properties' | 'relations' | 'copy';

export interface TrackShortcut {
  /** Clave del texto en track.shortcutsHelp.items. */
  id: string;
  /** Alternativas; cada una, teclas que van juntas. */
  keys: string[][];
  /** Secuencia: estas teclas después de las de `keys` (G, luego I). */
  then?: string[];
}

export interface TrackShortcutGroup {
  id: TrackShortcutGroupId;
  items: TrackShortcut[];
}

export const TRACK_SHORTCUTS: TrackShortcutGroup[] = [
  {
    id: 'general',
    items: [
      { id: 'commandMenu', keys: [['mod', 'K']] },
      { id: 'newIssue', keys: [['C']] },
      { id: 'search', keys: [['/']] },
      { id: 'filter', keys: [['F']] },
      { id: 'toggleBoard', keys: [['mod', 'B']] },
      { id: 'undo', keys: [['mod', 'Z']] },
      { id: 'redo', keys: [['mod', 'Shift', 'Z']] },
      { id: 'help', keys: [['?']] },
      { id: 'close', keys: [['Esc']] },
    ],
  },
  {
    id: 'navigation',
    items: [
      { id: 'goInbox', keys: [['G']], then: ['I'] },
      { id: 'goMyIssues', keys: [['G']], then: ['M'] },
      { id: 'goIssues', keys: [['G']], then: ['E'] },
      { id: 'goProjects', keys: [['G']], then: ['P'] },
      { id: 'goCycles', keys: [['G']], then: ['C'] },
      { id: 'goTriage', keys: [['G']], then: ['T'] },
      { id: 'goOverview', keys: [['G']], then: ['O'] },
      { id: 'goSettings', keys: [['G']], then: ['S'] },
    ],
  },
  {
    id: 'list',
    items: [
      { id: 'moveDown', keys: [['J']] },
      { id: 'moveUp', keys: [['K']] },
      { id: 'open', keys: [['Enter']] },
      { id: 'select', keys: [['X'], ['Shift', 'Click']] },
      { id: 'rename', keys: [['R']] },
      { id: 'delete', keys: [['mod', 'Backspace']] },
    ],
  },
  {
    id: 'properties',
    items: [
      { id: 'status', keys: [['S']] },
      { id: 'priority', keys: [['P']] },
      { id: 'priorityDirect', keys: [['Shift', '0–4']] },
      { id: 'assignee', keys: [['A']] },
      { id: 'assignMe', keys: [['I']] },
      { id: 'labels', keys: [['L']] },
      { id: 'removeLabels', keys: [['Shift', 'L']] },
      { id: 'estimate', keys: [['Shift', 'E']] },
      { id: 'dueDate', keys: [['Shift', 'D']] },
      { id: 'clearDueDate', keys: [['mod', 'Shift', 'D']] },
      { id: 'cycle', keys: [['Shift', 'C']] },
      { id: 'project', keys: [['Shift', 'P']] },
      { id: 'subscribe', keys: [['Shift', 'S']] },
      { id: 'moveTeam', keys: [['mod', 'Shift', 'M']] },
    ],
  },
  {
    id: 'relations',
    items: [
      { id: 'parent', keys: [['mod', 'Shift', 'P']] },
      { id: 'subIssue', keys: [['mod', 'Shift', 'O']] },
      { id: 'duplicate', keys: [['M']], then: ['M'] },
      { id: 'blockedBy', keys: [['M']], then: ['B'] },
      { id: 'blocks', keys: [['M']], then: ['X'] },
      { id: 'related', keys: [['M']], then: ['R'] },
    ],
  },
  {
    id: 'copy',
    items: [
      { id: 'copyId', keys: [['mod', '.']] },
      { id: 'copyBranch', keys: [['mod', 'Shift', '.']] },
      { id: 'copyLink', keys: [['mod', 'Shift', ',']] },
    ],
  },
];

/** Cómo se muestra una tecla: ⌘/⇧ en Mac, Ctrl/Shift en el resto. */
export function trackKeyLabel(key: string, isMac: boolean): string {
  if (key === 'mod') return isMac ? '⌘' : 'Ctrl';
  if (key === 'Shift') return isMac ? '⇧' : 'Shift';
  if (key === 'Backspace') return isMac ? '⌫' : 'Backspace';
  return key;
}

/** Normaliza para buscar: minúsculas y sin acentos. */
function fold(s: string): string {
  return s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().trim();
}

/**
 * Filtra la hoja por lo que se tipeó: coincide con el texto del atajo, el del
 * grupo o una tecla exacta ("s", "shift"). Los grupos que quedan vacíos se van.
 */
export function filterTrackShortcuts(
  groups: TrackShortcutGroup[],
  query: string,
  label: (id: string) => string,
  groupLabel: (id: TrackShortcutGroupId) => string,
): TrackShortcutGroup[] {
  const q = fold(query);
  if (!q) return groups;
  const out: TrackShortcutGroup[] = [];
  for (const g of groups) {
    const groupHit = fold(groupLabel(g.id)).includes(q);
    const items = groupHit
      ? g.items
      : g.items.filter((it) => {
          if (fold(label(it.id)).includes(q)) return true;
          const keys = [...it.keys.flat(), ...(it.then ?? [])].map(fold);
          return keys.includes(q);
        });
    if (items.length) out.push({ id: g.id, items });
  }
  return out;
}
