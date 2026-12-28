import { describe, expect, it } from 'vitest';
import { periodBounds, withinLimits } from '../../lib/calendar-limits';

// Zonas donde el cambio de hora salta la medianoche (00:00 → 01:00): ese día
// la medianoche local no existe y el día empieza a la 01:00.

describe('Cal limits: days that start at 01:00 because of DST', () => {
  it('Beirut: the day starts at the jump, not an hour before', () => {
    // 29/3/2026 00:00 (+02) pasa a 01:00 (+03): 2026-03-28T22:00Z.
    const { start, end } = periodBounds(new Date('2026-03-29T12:00:00Z'), 'day', 'Asia/Beirut');
    expect(start.toISOString()).toBe('2026-03-28T22:00:00.000Z');
    expect(end.toISOString()).toBe('2026-03-29T21:00:00.000Z');
  });

  it('Cairo: the day starts at the jump, not an hour before', () => {
    // 24/4/2026 00:00 (+02) pasa a 01:00 (+03): 2026-04-23T22:00Z.
    const { start } = periodBounds(new Date('2026-04-24T12:00:00Z'), 'day', 'Africa/Cairo');
    expect(start.toISOString()).toBe('2026-04-23T22:00:00.000Z');
  });

  it('Cairo: the day before ends at the jump', () => {
    const { start, end } = periodBounds(new Date('2026-04-23T12:00:00Z'), 'day', 'Africa/Cairo');
    expect(start.toISOString()).toBe('2026-04-22T22:00:00.000Z');
    expect(end.toISOString()).toBe('2026-04-23T22:00:00.000Z');
  });

  it('a 23:30 booking the night before does not count toward the next day', () => {
    // 23:30 del 28/3 en Beirut (+02) = 21:30Z; el 29 tiene tope de 1 por día.
    const lateNight = new Date('2026-03-28T21:30:00Z');
    expect(withinLimits([lateNight], new Date('2026-03-29T08:00:00Z'), { day: 1 }, 'Asia/Beirut')).toBe(true);
  });

  it('zones without a midnight jump keep their bounds', () => {
    const sp = periodBounds(new Date('2026-01-10T12:00:00Z'), 'day', 'America/Sao_Paulo');
    expect(sp.start.toISOString()).toBe('2026-01-10T03:00:00.000Z');
    const santiago = periodBounds(new Date('2026-09-06T15:00:00Z'), 'day', 'America/Santiago');
    expect(santiago.start.toISOString()).toBe('2026-09-06T04:00:00.000Z');
    const ny = periodBounds(new Date('2026-03-08T15:00:00Z'), 'day', 'America/New_York');
    expect(ny.start.toISOString()).toBe('2026-03-08T05:00:00.000Z');
    expect(ny.end.toISOString()).toBe('2026-03-09T04:00:00.000Z');
  });
});
