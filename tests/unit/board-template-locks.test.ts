import { describe, expect, it } from 'vitest';
import { BOARD_TEMPLATES, buildTemplateScene, type BoardTemplateKey } from '@/lib/board-templates';
import { BOARD_SHORTCUTS, MOD_KEY, modKeyLabel } from '@/lib/board-shortcuts';

type El = { id: string; type: string; locked?: boolean; fontSize?: number; containerId?: string | null; boundElements?: Array<{ id: string; type: string }> | null; roundness?: unknown };

function scene(key: BoardTemplateKey): El[] {
  let n = 0;
  return buildTemplateScene(key, (k) => k, () => `${key}-${++n}`).elements as El[];
}

/** Plantillas con estructura (columnas, cuadrantes, carriles, celdas) y las que son solo un diagrama. */
const FRAMED: BoardTemplateKey[] = ['retro', 'kanban', 'roadmap', 'swot', 'priorityMatrix', 'journey', 'leanCanvas', 'storyMap'];
const FREE: BoardTemplateKey[] = ['brainstorm', 'userFlow', 'mindMap', 'flowchart'];

describe('board: estructura bloqueada en las plantillas', () => {
  it('cubre todas las plantillas', () => {
    expect([...FRAMED, ...FREE].sort()).toEqual([...BOARD_TEMPLATES].sort());
  });

  it.each(FRAMED)('%s: la estructura nace bloqueada; título, pista y notas quedan libres', (key) => {
    const els = scene(key);
    const byId = new Map(els.map((e) => [e.id, e]));
    const locked = els.filter((e) => e.locked);
    expect(locked.length).toBeGreaterThan(0);
    // El título (36) y la pista (18 sin contenedor) se editan con doble clic: no se bloquean.
    for (const title of els.filter((e) => e.type === 'text' && e.fontSize === 36)) expect(title.locked).toBe(false);
    // Las notas (rectángulos redondeados) y su texto quedan libres para moverlas.
    for (const note of els.filter((e) => e.type === 'rectangle' && e.roundness)) {
      expect(note.locked, note.id).toBe(false);
      for (const b of note.boundElements ?? []) expect(byId.get(b.id)?.locked).toBe(false);
    }
    // Un texto dentro de una forma se bloquea con ella (y al revés).
    for (const t of els.filter((e) => e.containerId)) {
      expect(t.locked, t.id).toBe(byId.get(t.containerId!)?.locked);
    }
  });

  it.each(FREE)('%s: un diagrama sin estructura no bloquea nada', (key) => {
    expect(scene(key).filter((e) => e.locked)).toEqual([]);
  });
});

describe('board: atajo para bloquear', () => {
  it('la hoja lista Mod+Shift+L y Mod se muestra según la plataforma', () => {
    const item = BOARD_SHORTCUTS.flatMap((g) => g.items).find((i) => i.id === 'lockSelection');
    expect(item?.keys).toEqual([[MOD_KEY, 'Shift', 'L']]);
    expect(modKeyLabel(MOD_KEY, true)).toBe('⌘');
    expect(modKeyLabel(MOD_KEY, false)).toBe('Ctrl');
    expect(modKeyLabel('L', true)).toBe('L');
  });
});
