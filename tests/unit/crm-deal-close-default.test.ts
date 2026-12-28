/**
 * CRM: la fecha de cierre que propone el alta de un deal, como HubSpot: el
 * último día del mes para un deal abierto y hoy para uno que nace ganado o
 * perdido. Puro (el alta la calcula en el navegador con su reloj).
 */
import { describe, expect, it } from 'vitest';
import { defaultCloseDate, localToday } from '@/lib/crm-deal-close';

describe('fecha de cierre propuesta al crear un deal', () => {
  it('abierto: el último día del mes, con meses de 28, 29, 30 y 31 días', () => {
    expect(defaultCloseDate('open', '2026-12-21')).toBe('2026-12-31');
    expect(defaultCloseDate('open', '2026-12-31')).toBe('2026-12-31');
    expect(defaultCloseDate('open', '2027-02-01')).toBe('2027-02-28');
    expect(defaultCloseDate('open', '2028-02-10')).toBe('2028-02-29');
    expect(defaultCloseDate('open', '2027-04-30')).toBe('2027-04-30');
    expect(defaultCloseDate('open', '2027-01-01')).toBe('2027-01-31');
  });

  it('ganado o perdido: hoy (así no queda cerrado en el futuro)', () => {
    expect(defaultCloseDate('won', '2026-12-21')).toBe('2026-12-21');
    expect(defaultCloseDate('lost', '2027-02-01')).toBe('2027-02-01');
  });

  it('una fecha que no es YYYY-MM-DD vuelve igual', () => {
    expect(defaultCloseDate('open', '')).toBe('');
    expect(defaultCloseDate('open', '21/12/2026')).toBe('21/12/2026');
  });

  it('hoy en el reloj local, con ceros', () => {
    expect(localToday(new Date(2027, 0, 5, 23, 59))).toBe('2027-01-05');
    expect(localToday(new Date(2026, 11, 31, 0, 1))).toBe('2026-12-31');
  });
});
