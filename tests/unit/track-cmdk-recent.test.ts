import { describe, expect, it } from 'vitest';
import { recentCmdkItems, RECENT_CMDK_MAX } from '@/components/track/recentIssues';

/** ⌘K en Track sin tipear: los vistos hace poco como filas de la paleta, en el orden que devuelve el servidor. */
describe('recentCmdkItems', () => {
  const rows = Array.from({ length: 8 }, (_, n) => ({ id: `i${n}`, identifier: `ENG-${n + 1}`, title: `Issue ${n + 1}` }));

  it('título como texto, el ID a la derecha y el link al issue, sin pasar del tope', () => {
    const items = recentCmdkItems(rows);
    expect(items).toHaveLength(RECENT_CMDK_MAX);
    expect(items[0]).toEqual({ group: 'trackRecent', label: 'Issue 1', meta: 'ENG-1', href: '/app/track/issues/i0' });
    expect(items.map((i) => i.meta)).toEqual(['ENG-1', 'ENG-2', 'ENG-3', 'ENG-4', 'ENG-5']);
  });

  it('sin vistos (o sin acceso a ninguno) no agrega nada', () => {
    expect(recentCmdkItems([])).toEqual([]);
  });

  it('un ID raro no rompe el link', () => {
    expect(recentCmdkItems([{ id: 'a/b?c', identifier: 'X-1', title: 't' }])[0].href).toBe('/app/track/issues/a%2Fb%3Fc');
  });
});
