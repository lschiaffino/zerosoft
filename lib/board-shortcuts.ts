/**
 * Atajos propios de Board (los que agregamos encima de Excalidraw). La hoja del
 * editor los lista; los textos viven en messages/<locale>/board.json bajo
 * `shortcuts.items.<id>`. Cada alternativa de teclas es una combinación.
 * `Mod` es ⌘ en Mac y Ctrl en el resto (la hoja lo resuelve con modKeyLabel).
 */

/** Tecla que la hoja muestra como ⌘ o Ctrl según la plataforma. */
export const MOD_KEY = 'Mod';

/** Cómo se escribe una tecla en la hoja: `Mod` pasa a ⌘ en Mac y a Ctrl en el resto. */
export function modKeyLabel(key: string, isMac: boolean): string {
  return key === MOD_KEY ? (isMac ? '⌘' : 'Ctrl') : key;
}
export interface BoardShortcut {
  id: string;
  /** Alternativas: cada una es una combinación (teclas que se pulsan juntas). */
  keys: string[][];
}

export interface BoardShortcutGroup {
  id: 'stickies' | 'canvas' | 'present';
  items: BoardShortcut[];
}

export const BOARD_SHORTCUTS: BoardShortcutGroup[] = [
  {
    id: 'stickies',
    items: [
      { id: 'newSticky', keys: [['N']] },
      { id: 'nextRight', keys: [['Tab']] },
      { id: 'nextBelow', keys: [['Shift', 'Tab']] },
      { id: 'nextDirection', keys: [['Alt', '←'], ['Alt', '→'], ['Alt', '↑'], ['Alt', '↓']] },
    ],
  },
  {
    id: 'canvas',
    items: [
      { id: 'minimap', keys: [['M']] },
      // De Excalidraw, pero lo listamos: las plantillas nacen con la estructura bloqueada.
      { id: 'lockSelection', keys: [[MOD_KEY, 'Shift', 'L']] },
      { id: 'stopFollowing', keys: [['Esc']] },
    ],
  },
  {
    id: 'present',
    items: [
      { id: 'nextSlide', keys: [['→'], ['Space'], ['Enter']] },
      { id: 'prevSlide', keys: [['←'], ['Backspace']] },
      { id: 'firstLast', keys: [['Home'], ['End']] },
      { id: 'exitPresent', keys: [['Esc']] },
    ],
  },
];
