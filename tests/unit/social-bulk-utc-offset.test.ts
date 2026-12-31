import { describe, expect, it } from 'vitest';
import { parseBulkCsv, utcOffset } from '@/lib/social-bulk';

const NOW = new Date('2026-11-16T12:00:00Z');
const opts = { tz: 'America/Argentina/Buenos_Aires', dayFirst: true, now: NOW };

describe('social bulk: dates with an explicit UTC offset', () => {
  it('reads Z as UTC, not as local time', () => {
    const { rows } = parseBulkCsv('date,text\n2026-11-20T09:30:00Z,Hola\n', opts);
    expect(rows[0].errors).toEqual([]);
    expect(rows[0].scheduledAt).toBe('2026-11-20T09:30:00.000Z');
  });

  it('honors a numeric offset', () => {
    const { rows } = parseBulkCsv('date,text\n2026-11-20T09:30-05:00,Hola\n2026-11-20 09:30 +0100,Chau\n', opts);
    expect(rows.map((r) => r.scheduledAt)).toEqual(['2026-11-20T14:30:00.000Z', '2026-11-20T08:30:00.000Z']);
  });

  it('accepts milliseconds (what a script writes with toISOString)', () => {
    const { rows } = parseBulkCsv('date,text\n2026-11-20T09:30:00.000Z,Hola\n', opts);
    expect(rows[0].errors).toEqual([]);
    expect(rows[0].scheduledAt).toBe('2026-11-20T09:30:00.000Z');
  });

  it('keeps reading dates without an offset in the chosen zone', () => {
    const { rows } = parseBulkCsv('date,text\n2026-11-20T09:30,Hola\n', opts);
    expect(rows[0].scheduledAt).toBe('2026-11-20T12:30:00.000Z');
  });

  it('utcOffset', () => {
    expect(utcOffset('2026-11-20T09:30Z')).toBe(0);
    expect(utcOffset('2026-11-20T09:30:00-03:00')).toBe(-180);
    expect(utcOffset('20/11/2026 18:00 +0530')).toBe(330);
    expect(utcOffset('2026-11-20T09:30')).toBeNull();
    expect(utcOffset('2026-11-20')).toBeNull();
  });
});
