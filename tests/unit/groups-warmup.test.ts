import { describe, expect, it } from 'vitest';
import { WARMUP_DAYS, lineWarmup, warmupOverLimit } from '@/lib/groups-warmup';

const now = new Date('2026-12-14T12:00:00Z');
const linkedDaysAgo = (d: number, hours = 0) => new Date(now.getTime() - d * 86_400_000 - hours * 3_600_000).toISOString().replace('T', ' ').slice(0, 19);

describe('lineWarmup', () => {
  it('sube el tope sugerido con la edad de la línea', () => {
    expect(lineWarmup({ provider: 'managed', createdAt: linkedDaysAgo(0) }, now)).toMatchObject({ ageDays: 0, perDay: 20 });
    expect(lineWarmup({ provider: 'managed', createdAt: linkedDaysAgo(2, 23) }, now)).toMatchObject({ ageDays: 2, perDay: 20 });
    expect(lineWarmup({ provider: 'evolution', createdAt: linkedDaysAgo(3) }, now)).toMatchObject({ ageDays: 3, perDay: 50 });
    expect(lineWarmup({ provider: 'waha', createdAt: linkedDaysAgo(7) }, now)).toMatchObject({ ageDays: 7, perDay: 100 });
    expect(lineWarmup({ provider: 'fake', createdAt: linkedDaysAgo(13, 23) }, now)).toMatchObject({ ageDays: 13, perDay: 100 });
  });

  it('termina a las dos semanas de vincularla', () => {
    expect(lineWarmup({ provider: 'managed', createdAt: linkedDaysAgo(WARMUP_DAYS) }, now)).toBeNull();
    expect(lineWarmup({ provider: 'managed', createdAt: linkedDaysAgo(90) }, now)).toBeNull();
    const w = lineWarmup({ provider: 'managed', createdAt: '2026-12-10 09:30:00' }, now);
    expect(w?.endsAt).toBe('2026-12-24T09:30:00.000Z');
  });

  it('no aplica a la API oficial ni a la línea de ejemplo, ni a una fecha rota', () => {
    expect(lineWarmup({ provider: 'cloud', createdAt: linkedDaysAgo(0) }, now)).toBeNull();
    expect(lineWarmup({ provider: 'sample', createdAt: linkedDaysAgo(0) }, now)).toBeNull();
    expect(lineWarmup({ provider: 'managed', createdAt: '' }, now)).toBeNull();
    expect(lineWarmup({ provider: 'managed', createdAt: 'nope' }, now)).toBeNull();
  });

  it('una fecha en el futuro (reloj corrido) cuenta como hoy', () => {
    expect(lineWarmup({ provider: 'managed', createdAt: '2026-12-15 12:00:00' }, now)).toMatchObject({ ageDays: 0, perDay: 20 });
  });
});

describe('warmupOverLimit', () => {
  const young = { provider: 'managed' as const, createdAt: linkedDaysAgo(1) };
  it('avisa solo si el envío pasa el tope sugerido', () => {
    expect(warmupOverLimit(young, 20, now)).toBeNull();
    expect(warmupOverLimit(young, 21, now)).toMatchObject({ perDay: 20 });
    expect(warmupOverLimit({ provider: 'managed', createdAt: linkedDaysAgo(30) }, 500, now)).toBeNull();
    expect(warmupOverLimit(undefined, 500, now)).toBeNull();
  });
});
