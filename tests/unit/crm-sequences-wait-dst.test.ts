import { describe, expect, it } from 'vitest';
import { addWaitDays, nextSendSlot } from '@/lib/crm-sequences';

/**
 * Una espera de N días corridos mantiene la hora local aunque en el medio cambie el horario de verano, igual que la
 * espera en días hábiles. Sumar N × 24 h corría el envío una hora y, cerca del cierre de la ventana, lo pasaba al
 * día siguiente.
 */
const NY = { timezone: 'America/New_York', windowStart: '09:00', windowEnd: '17:00', businessDays: false };

describe('sequence waits across a daylight saving change', () => {
  it('keeps the local time when the clocks go forward', () => {
    // Viernes 12/3/2027 16:30 EST (UTC-5); el domingo 14/3 pasa a EDT (UTC-4). Tres días después: lunes 16:30 EDT.
    const from = new Date('2027-03-12T21:30:00Z');
    expect(addWaitDays(from, 3, NY).toISOString()).toBe('2027-03-15T20:30:00.000Z');
  });

  it('keeps the local time when the clocks go back', () => {
    // Viernes 5/11/2027 09:30 EDT; el domingo 7/11 vuelve a EST. Tres días después: lunes 09:30 EST.
    const from = new Date('2027-11-05T13:30:00Z');
    expect(addWaitDays(from, 3, NY).toISOString()).toBe('2027-11-08T14:30:00.000Z');
  });

  it('so a step near the end of the window still goes out that day', () => {
    const next = addWaitDays(new Date('2027-03-12T21:30:00Z'), 3, NY);
    // 16:30 local, dentro de la ventana 09:00–17:00: sale en ese momento, no el martes a las 09:00.
    expect(nextSendSlot(next, NY).toISOString()).toBe('2027-03-15T20:30:00.000Z');
  });

  it('is unchanged away from a clock change and for business days', () => {
    const from = new Date('2027-01-06T15:00:00Z'); // miércoles 10:00 EST
    expect(addWaitDays(from, 2, NY).toISOString()).toBe('2027-01-08T15:00:00.000Z');
    expect(addWaitDays(from, 0, NY).toISOString()).toBe(from.toISOString());
    // Días hábiles: miércoles + 3 → lunes, a la misma hora local.
    expect(addWaitDays(from, 3, { ...NY, businessDays: true }).toISOString()).toBe('2027-01-11T15:00:00.000Z');
  });
});
