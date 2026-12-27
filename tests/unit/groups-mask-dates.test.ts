/**
 * Lines: a quien se le ocultan los teléfonos, las fechas de un texto libre
 * (nota, tarea, export, auditoría) no se le enmascaran como si fueran un
 * número; los teléfonos sí. Números de prueba (555) y datos inventados.
 */
import { describe, expect, it } from 'vitest';
import { maskPhoneText, unmaskEdit } from '@/lib/groups-mask';

describe('maskPhoneText con fechas', () => {
  it('deja las fechas ISO y las de día-mes-año', () => {
    expect(maskPhoneText('Renovación el 2026-12-27')).toBe('Renovación el 2026-12-27');
    expect(maskPhoneText('vence 27-12-2026, avisar')).toBe('vence 27-12-2026, avisar');
    expect(maskPhoneText('turno 2026-01-05 10:30 hs')).toBe('turno 2026-01-05 10:30 hs');
  });

  it('sigue enmascarando los teléfonos, también al lado de una fecha', () => {
    expect(maskPhoneText('llamar al +1 555 010 0199')).toBe('llamar al +15 ••• 99');
    expect(maskPhoneText('5550100199')).toBe('+55 ••• 99');
    expect(maskPhoneText('2026-12-27: llamar al 555-010-0199')).toBe('2026-12-27: llamar al +55 ••• 99');
  });

  it('una secuencia que no es una fecha válida se trata como teléfono', () => {
    expect(maskPhoneText('2026-13-45')).toBe('+20 ••• 45');
  });

  it('editar con la máscara no toca la fecha y devuelve el teléfono', () => {
    const original = '2026-12-27 llamar al 555-010-0199';
    const edited = `${maskPhoneText(original)} (hecho)`;
    expect(edited).toBe('2026-12-27 llamar al +55 ••• 99 (hecho)');
    expect(unmaskEdit(original, edited)).toBe('2026-12-27 llamar al 555-010-0199 (hecho)');
  });
});
