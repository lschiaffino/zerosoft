import { describe, expect, it } from 'vitest';
import { TAB_ROW_EDGE, tabRowTarget } from '@/lib/tab-row';

// Una fila de 358px (390 menos el margen de la página) con 396px de pestañas: scrollea hasta 38px.
const row = { clientWidth: 358, scrollWidth: 396 };

describe('tabRowTarget', () => {
  it('una fila que entra no se mueve', () => {
    expect(tabRowTarget({ scrollLeft: 0, clientWidth: 358, scrollWidth: 358, start: 300, width: 50 }, 'center')).toBeNull();
  });

  it('si la activa ya se ve entera, la fila queda al principio (la primera pestaña entera)', () => {
    expect(tabRowTarget({ ...row, scrollLeft: 0, start: 182, width: 98 }, 'center')).toBeNull();
    // Aunque roce el borde derecho, que se esfuma: entera es suficiente en reposo.
    expect(tabRowTarget({ ...row, scrollLeft: 0, start: 270, width: 88 }, 'center')).toBeNull();
  });

  it('la activa cortada por el borde corre la fila; la última va hasta el final', () => {
    expect(tabRowTarget({ ...row, scrollLeft: 0, start: 290, width: 78 }, 'center')).not.toBeNull();
    // La última pestaña: la fila corre hasta el final (ahí no se esfuma nada).
    expect(tabRowTarget({ ...row, scrollLeft: 0, start: 319, width: 77 }, 'center')).toBe(38);
  });

  it('centra la activa en una fila larga', () => {
    const t = tabRowTarget({ scrollLeft: 0, clientWidth: 358, scrollWidth: 1200, start: 600, width: 100 }, 'center');
    expect(t).toBe(600 - (358 - 100) / 2);
  });

  it('con el teclado corre lo justo y deja la pestaña fuera de la sombra', () => {
    const long = { clientWidth: 358, scrollWidth: 1200 };
    // A la derecha: su borde derecho queda a TAB_ROW_EDGE del borde de la fila.
    expect(tabRowTarget({ ...long, scrollLeft: 100, start: 440, width: 60 }, 'nearest')).toBe(440 + 60 - 358 + TAB_ROW_EDGE);
    // A la izquierda: su borde izquierdo queda a TAB_ROW_EDGE.
    expect(tabRowTarget({ ...long, scrollLeft: 300, start: 310, width: 60 }, 'nearest')).toBe(310 - TAB_ROW_EDGE);
    // Cerca del principio vuelve a 0 (sin sombra a la izquierda).
    expect(tabRowTarget({ ...long, scrollLeft: 50, start: 10, width: 60 }, 'nearest')).toBe(0);
    // Ya se ve fuera de la sombra: no se mueve.
    expect(tabRowTarget({ ...long, scrollLeft: 300, start: 400, width: 60 }, 'nearest')).toBeNull();
  });
});
