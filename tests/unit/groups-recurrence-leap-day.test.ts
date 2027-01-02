import { describe, expect, it } from 'vitest';
import { nextRun, normalizeRule, upcomingRuns } from '../../lib/groups-recurrence';

describe('groups recurrence: días que no vienen todos los años', () => {
  const leap = normalizeRule({ freq: 'cron', cron: '0 9 29 2 *' });

  it('un cron del 29 de febrero encuentra el próximo año bisiesto', () => {
    expect(nextRun(leap, 'UTC', new Date('2027-01-02T04:00:00Z'))?.toISOString()).toBe('2028-02-29T09:00:00.000Z');
  });

  it('después de correr un 29/2 la serie sigue (no termina)', () => {
    expect(nextRun(leap, 'UTC', new Date('2028-02-29T09:00:00Z'))?.toISOString()).toBe('2032-02-29T09:00:00.000Z');
    expect(upcomingRuns(leap, 'America/Argentina/Buenos_Aires', new Date('2027-01-02T00:00:00Z'), 2).map((d) => d.toISOString())).toEqual([
      '2028-02-29T12:00:00.000Z',
      '2032-02-29T12:00:00.000Z',
    ]);
  });

  it('un día que no existe nunca sigue sin próxima corrida (y termina rápido)', () => {
    expect(nextRun(normalizeRule({ freq: 'cron', cron: '0 9 30 2 *' }), 'UTC', new Date('2027-01-02T04:00:00Z'))).toBeNull();
  });

  it('desde 2096 saltea 2100 (no es bisiesto) y llega a 2104', () => {
    expect(nextRun(leap, 'UTC', new Date('2096-03-01T00:00:00Z'))?.toISOString()).toBe('2104-02-29T09:00:00.000Z');
  });
});
