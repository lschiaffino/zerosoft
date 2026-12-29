import { describe, expect, it } from 'vitest';
import { dayToMs, msToDay, surveyDisplayStatus } from '@/lib/analytics/surveys-core';

// Las fechas de inicio y fin de una encuesta son días en la zona del proyecto.
// Un proyecto con zona IANA guarda tz_offset_min en 0: el editor tiene que usar la zona.
describe('survey start/end days in the project time zone', () => {
  it('ends a survey at local midnight in an IANA zone, not at UTC midnight', () => {
    const end = dayToMs('2026-12-31', 'America/Argentina/Buenos_Aires', 'end')!;
    expect(new Date(end + 1).toISOString()).toBe('2027-01-01T03:00:00.000Z');
    const start = dayToMs('2026-12-31', 'America/Argentina/Buenos_Aires', 'start')!;
    expect(new Date(start).toISOString()).toBe('2026-12-31T03:00:00.000Z');
    // A las 21:00 del 31 en Buenos Aires la encuesta sigue corriendo.
    const nineAtNight = Date.parse('2027-01-01T00:00:00Z');
    expect(surveyDisplayStatus({ status: 'running', startAt: start, endAt: end }, nineAtNight)).toBe('running');
  });

  it('follows daylight saving time', () => {
    // Nueva York: UTC−5 en enero, UTC−4 en julio.
    expect(new Date(dayToMs('2026-01-15', 'America/New_York', 'start')!).toISOString()).toBe('2026-01-15T05:00:00.000Z');
    expect(new Date(dayToMs('2026-07-15', 'America/New_York', 'start')!).toISOString()).toBe('2026-07-15T04:00:00.000Z');
    // El día del cambio (8 de marzo de 2026) dura 23 horas.
    const s = dayToMs('2026-03-08', 'America/New_York', 'start')!;
    const e = dayToMs('2026-03-08', 'America/New_York', 'end')!;
    expect(e + 1 - s).toBe(23 * 3_600_000);
  });

  it('round-trips the day shown in the editor', () => {
    for (const tz of ['America/Argentina/Buenos_Aires', 'Asia/Kolkata', 'Pacific/Auckland', 'America/New_York'] as const) {
      for (const day of ['2026-01-01', '2026-03-08', '2026-06-30', '2026-11-01', '2026-12-31']) {
        expect(msToDay(dayToMs(day, tz, 'start'), tz)).toBe(day);
        expect(msToDay(dayToMs(day, tz, 'end'), tz)).toBe(day);
      }
    }
  });

  it('keeps fixed offsets for projects without a zone name', () => {
    expect(dayToMs('2026-11-01', -180, 'start')).toBe(Date.parse('2026-11-01T03:00:00Z'));
    expect(dayToMs('2026-11-01', -180, 'end')).toBe(Date.parse('2026-11-02T03:00:00Z') - 1);
    expect(msToDay(Date.parse('2026-11-02T02:59:00Z'), -180)).toBe('2026-11-01');
    expect(msToDay(null, 'America/New_York')).toBe('');
  });
});
