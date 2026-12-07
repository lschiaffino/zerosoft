import { describe, expect, it } from 'vitest';
import { computeNextRun } from '@/lib/flow';

// 2026-03-13 es viernes, 2026-03-14 sábado, 2026-03-16 lunes.
describe('schedule diario con días', () => {
  const base = { mode: 'daily', time: '09:00', timezone: 'UTC' };

  it('sin días corre todos los días', () => {
    const from = new Date('2026-03-13T10:00:00Z');
    expect(computeNextRun(base, from).toISOString()).toBe('2026-03-14T09:00:00.000Z');
  });

  it('weekdays salta el fin de semana', () => {
    const from = new Date('2026-03-13T10:00:00Z');
    expect(computeNextRun({ ...base, days: 'weekdays' }, from).toISOString()).toBe('2026-03-16T09:00:00.000Z');
  });

  it('weekdays corre hoy si es día hábil y la hora no pasó', () => {
    const from = new Date('2026-03-12T07:00:00Z');
    expect(computeNextRun({ ...base, days: 'weekdays' }, from).toISOString()).toBe('2026-03-12T09:00:00.000Z');
  });

  it('weekends salta los días hábiles', () => {
    const from = new Date('2026-03-11T10:00:00Z');
    expect(computeNextRun({ ...base, days: 'weekends' }, from).toISOString()).toBe('2026-03-14T09:00:00.000Z');
  });

  it('usa el día de la semana de la zona del flow', () => {
    // Viernes 23:00 en Los Ángeles ya es sábado en UTC; 09:00 PDT del lunes = 16:00 UTC.
    const from = new Date('2026-03-14T06:30:00Z');
    expect(
      computeNextRun({ mode: 'daily', time: '09:00', timezone: 'America/Los_Angeles', days: 'weekdays' }, from).toISOString(),
    ).toBe('2026-03-16T16:00:00.000Z');
  });

  it('un valor desconocido se trata como todos los días', () => {
    const from = new Date('2026-03-13T10:00:00Z');
    expect(computeNextRun({ ...base, days: 'nope' }, from).toISOString()).toBe('2026-03-14T09:00:00.000Z');
  });
});
