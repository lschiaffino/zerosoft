import { describe, expect, it } from 'vitest';
import { formatPhoneDisplay } from '@/lib/crm-calls';
import { formatPhone } from '@/components/inbox/wa/util';

// Números inventados (ceros y 555). El CRM muestra el teléfono igual que Lines e
// Inbox, y nunca parte mal lo que la persona escribió con sus espacios.
describe('formatPhoneDisplay fuera de +1, Argentina, Brasil y México', () => {
  it('Chile, Colombia, Uruguay, España y Reino Unido como en Lines e Inbox', () => {
    for (const d of ['56900000001', '573000000001', '59890000001', '34600000001', '447700000001']) {
      expect(formatPhoneDisplay(`+${d}`)).toBe(formatPhone(d));
    }
    expect(formatPhoneDisplay('+34600000001')).toBe('+34 600 00 00 01');
    expect(formatPhoneDisplay('+59899123456')).toBe('+598 99 123 456');
  });

  it('lo guardado como "+código número" (el import) también', () => {
    expect(formatPhoneDisplay('+34 600000001')).toBe('+34 600 00 00 01');
    expect(formatPhoneDisplay('+56 900000001')).toBe('+56 9 0000 0001');
  });

  it('respeta los grupos que escribió la persona en un país sin formato propio', () => {
    expect(formatPhoneDisplay('+51 900 000 001')).toBe('+51 900 000 001');
    expect(formatPhoneDisplay('+33 6 00 00 00 01')).toBe('+33 6 00 00 00 01');
    expect(formatPhoneDisplay('+49 30  0000 0001')).toBe('+49 30 0000 0001');
    expect(formatPhoneDisplay('+44 20 7946 0000')).toBe('+44 20 7946 0000');
  });

  it('un +1 corto o largo sigue con el código 1', () => {
    expect(formatPhoneDisplay('+1 555 0105')).toBe('+1 555 0105');
    expect(formatPhoneDisplay('+15550105')).toBe('+1 555 0105');
  });

  it('lo de siempre no cambia', () => {
    expect(formatPhoneDisplay('+14155550132')).toBe('+1 415 555 0132');
    expect(formatPhoneDisplay('+1 (415) 555-0132')).toBe('+1 415 555 0132');
    expect(formatPhoneDisplay('+54 9 11 5555 0100')).toBe('+54 9 11 5555-0100');
    expect(formatPhoneDisplay('+525512345678')).toBe('+52 55 1234 5678');
    expect(formatPhoneDisplay('+81000000001')).toBe('+81 0 0000 0001');
    expect(formatPhoneDisplay('11 5555 0100')).toBe('11 5555 0100');
    expect(formatPhoneDisplay('ext. 12')).toBe('ext. 12');
  });
});
