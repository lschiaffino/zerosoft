import { describe, expect, it } from 'vitest';
import { pickRange, runEach, selectable } from '@/lib/crew/bulk';

describe('Crew: elegir varias tareas para archivar', () => {
  it('solo se eligen tareas propias que no corren, o ya archivadas; las de otros nunca', () => {
    expect(selectable({ mine: true, archivedAt: null, status: 'done' })).toBe(true);
    expect(selectable({ mine: true, archivedAt: null, status: 'failed' })).toBe(true);
    expect(selectable({ mine: true, archivedAt: '2026-12-28T00:00:00Z', status: 'done' })).toBe(true);
    expect(selectable({ mine: true, archivedAt: null, status: 'running' })).toBe(false);
    expect(selectable({ mine: true, archivedAt: null, status: 'queued' })).toBe(false);
    // Una tarea compartida por otra persona: sin acceso para archivarla, no se puede elegir.
    expect(selectable({ mine: false, archivedAt: null, status: 'done' })).toBe(false);
    expect(selectable({ mine: false, archivedAt: '2026-12-28T00:00:00Z', status: 'done' })).toBe(false);
  });

  it('un clic elige o suelta una; Shift + clic elige el rango desde la última tocada', () => {
    const order = ['a', 'b', 'c', 'd', 'e'];
    let sel = pickRange(order, new Set(), 'b', true);
    expect([...sel]).toEqual(['b']);
    sel = pickRange(order, sel, 'e', true, 'b');
    expect([...sel].sort()).toEqual(['b', 'c', 'd', 'e']);
    // Shift + clic para soltar suelta el rango entero, hacia arriba también.
    sel = pickRange(order, sel, 'c', false, 'e');
    expect([...sel]).toEqual(['b']);
    // Un ancla que ya no se ve (otra búsqueda): solo la tocada.
    sel = pickRange(order, sel, 'd', true, 'zz');
    expect([...sel].sort()).toEqual(['b', 'd']);
    // No cambia el conjunto que se pasó.
    const before = new Set(['a']);
    pickRange(order, before, 'b', true);
    expect([...before]).toEqual(['a']);
  });

  it('corre de a pocos y separa lo que salió bien de lo que no, con el primer error', async () => {
    let running = 0;
    let peak = 0;
    const r = await runEach(['1', '2', '3', '4', '5', '6'], async (id) => {
      running++;
      peak = Math.max(peak, running);
      await new Promise((ok) => setTimeout(ok, 5));
      running--;
      if (id === '3') return { ok: false, error: 'still_running' };
      if (id === '5') throw new Error('offline');
      return { ok: true, value: Number(id) };
    }, 2);
    expect(peak).toBeLessThanOrEqual(2);
    expect(r.done.map((d) => d.id).sort()).toEqual(['1', '2', '4', '6']);
    expect(r.failed.sort()).toEqual(['3', '5']);
    expect(r.error).toBe('still_running');
    expect(await runEach([], async () => ({ ok: true, value: 1 }))).toEqual({ done: [], failed: [], error: null });
  });
});
