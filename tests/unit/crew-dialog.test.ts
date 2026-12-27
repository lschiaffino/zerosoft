import { describe, expect, it } from 'vitest';
import { outsideRect } from '@/components/crew/ui';

describe('outsideRect: solo el fondo cierra los diálogos de Crew', () => {
  const r = { left: 100, right: 600, top: 50, bottom: 450 };
  it('afuera por cualquier lado', () => {
    expect(outsideRect(r, 4, 4)).toBe(true);
    expect(outsideRect(r, 700, 200)).toBe(true);
    expect(outsideRect(r, 300, 460)).toBe(true);
    expect(outsideRect(r, 99, 200)).toBe(true);
  });
  it('adentro, también sobre el borde o el relleno del propio diálogo', () => {
    expect(outsideRect(r, 300, 200)).toBe(false);
    expect(outsideRect(r, 100, 50)).toBe(false);
    expect(outsideRect(r, 600, 450)).toBe(false);
  });
});
