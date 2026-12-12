import { describe, expect, it } from 'vitest';
import { pickActivityDates } from '@/lib/crm-activity-dates';

describe('pickActivityDates', () => {
  it('devuelve solo las tres fechas de la fila', () => {
    const row = {
      id: 'c1',
      name: 'x',
      custom: '{"f":"v"}',
      last_activity_at: '2026-12-01 10:00:00',
      last_contacted_at: null,
      next_activity_at: '2026-12-20',
    };
    expect(pickActivityDates(row)).toEqual({
      last_activity_at: '2026-12-01 10:00:00',
      last_contacted_at: null,
      next_activity_at: '2026-12-20',
    });
    expect(Object.keys(pickActivityDates(row)).sort()).toEqual(['last_activity_at', 'last_contacted_at', 'next_activity_at']);
  });

  it('las fechas que faltan quedan en null', () => {
    expect(pickActivityDates({ last_activity_at: '2026-12-01' })).toEqual({
      last_activity_at: '2026-12-01',
      last_contacted_at: null,
      next_activity_at: null,
    });
  });
});
