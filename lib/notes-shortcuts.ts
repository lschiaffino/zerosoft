/**
 * Atajos de teclado de Notes que lista la hoja "Keyboard shortcuts". Solo van
 * los que existen hoy (DocsEditor y NotesApp); los textos viven en
 * messages/<locale>/notes.json bajo `shortcuts.items.<id>`. `mod` es ⌘ en Mac
 * y Ctrl en el resto. Cada alternativa de `keys` es una combinación.
 */
export interface NoteShortcut {
  id: string;
  keys: string[][];
}

export interface NoteShortcutGroup {
  id: 'general' | 'text' | 'blocks';
  items: NoteShortcut[];
}

export const NOTE_SHORTCUTS: NoteShortcutGroup[] = [
  {
    id: 'general',
    items: [
      { id: 'newNote', keys: [['N']] },
      { id: 'search', keys: [['/']] },
      { id: 'searchAll', keys: [['mod', 'K']] },
      { id: 'shortcuts', keys: [['?'], ['mod', '/']] },
      { id: 'exitFocus', keys: [['Esc']] },
    ],
  },
  {
    id: 'text',
    items: [
      { id: 'bold', keys: [['mod', 'B']] },
      { id: 'italic', keys: [['mod', 'I']] },
      { id: 'underline', keys: [['mod', 'U']] },
      { id: 'link', keys: [['mod', 'K']] },
      { id: 'slash', keys: [['/']] },
    ],
  },
  {
    id: 'blocks',
    items: [
      { id: 'selectBlock', keys: [['Esc']] },
      { id: 'extendSelection', keys: [['Shift', '↑'], ['Shift', '↓']] },
      { id: 'moveBlock', keys: [['Alt', 'Shift', '↑'], ['Alt', 'Shift', '↓']] },
      { id: 'duplicateBlock', keys: [['mod', 'D']] },
      { id: 'indent', keys: [['Tab'], ['Shift', 'Tab']] },
    ],
  },
];

/** `mod` según la plataforma: ⌘ en Mac, Ctrl en el resto. */
export function keyLabel(key: string, isMac: boolean): string {
  return key === 'mod' ? (isMac ? '⌘' : 'Ctrl') : key;
}
