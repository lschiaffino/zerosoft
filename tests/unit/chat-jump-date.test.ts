/**
 * Ir a una fecha desde la búsqueda del chat (components/groups/wa/ChatSearch.tsx): el día elegido en la hora local
 * se vuelve el comienzo de ese día y el del siguiente, en UTC; un día que no existe no vale.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { dayBounds, localDay } from '@/components/groups/wa/ChatSearch';

describe('ir a una fecha', () => {
  beforeEach(() => vi.stubEnv('TZ', 'America/Argentina/Buenos_Aires'));
  afterEach(() => vi.unstubAllEnvs());

  it('el día local va de su medianoche a la del día siguiente', () => {
    const b = dayBounds('2026-12-10')!;
    expect(new Date(b.start).getFullYear()).toBe(2026);
    expect(localDay(new Date(b.start))).toBe('2026-12-10');
    expect(localDay(new Date(b.end))).toBe('2026-12-11');
    expect(Date.parse(b.end) - Date.parse(b.start)).toBe(24 * 3_600_000);
  });

  it('a fin de mes y de año pasa al día siguiente', () => {
    expect(localDay(new Date(dayBounds('2026-12-31')!.end))).toBe('2027-01-01');
    expect(localDay(new Date(dayBounds('2028-02-28')!.end))).toBe('2028-02-29');
  });

  it('lo que no es una fecha no vale', () => {
    for (const bad of ['', '2026-13-01', '2026-02-30', '10/12/2026', '2026-1-5']) expect(dayBounds(bad)).toBeNull();
  });

  it('hoy en la hora local', () => {
    const d = new Date(2026, 0, 5, 23, 30);
    expect(localDay(d)).toBe('2026-01-05');
  });
});
