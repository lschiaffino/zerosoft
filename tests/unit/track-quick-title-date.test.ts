import { describe, expect, it } from 'vitest';
import { parseQuickTitle } from '@/lib/track-tasks';

// Quick-create: "@YYYY-MM-DD" solo cuenta como vencimiento si es un día que existe. Antes "@2026-02-30" se
// guardaba tal cual (el server solo mira el formato) y la lista lo mostraba como 2 de marzo.
describe('parseQuickTitle: fechas que no existen', () => {
  const today = '2026-10-13';

  it('deja en el título un día imposible, sin vencimiento', () => {
    expect(parseQuickTitle('Deploy @2026-02-30', today)).toEqual({ title: 'Deploy @2026-02-30' });
    expect(parseQuickTitle('Deploy @2026-13-01', today)).toEqual({ title: 'Deploy @2026-13-01' });
    expect(parseQuickTitle('Deploy @2026-00-10', today)).toEqual({ title: 'Deploy @2026-00-10' });
    expect(parseQuickTitle('Deploy @2027-02-29', today)).toEqual({ title: 'Deploy @2027-02-29' });
    expect(parseQuickTitle('Deploy @2026-04-31 !high', today)).toEqual({ title: 'Deploy @2026-04-31', priority: 'high' });
  });

  it('sigue tomando los días reales, también el 29 de febrero bisiesto', () => {
    expect(parseQuickTitle('Deploy @2028-02-29', today)).toEqual({ title: 'Deploy', dueDate: '2028-02-29' });
    expect(parseQuickTitle('Deploy @2026-12-31', today)).toEqual({ title: 'Deploy', dueDate: '2026-12-31' });
    expect(parseQuickTitle('Deploy @2026-01-01', today)).toEqual({ title: 'Deploy', dueDate: '2026-01-01' });
  });
});
