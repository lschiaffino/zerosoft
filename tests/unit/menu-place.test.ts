import { describe, expect, it } from 'vitest';
import { menuPlace, menuPlaceAt, menuPlaceNear } from '@/lib/menu-place';

const btn = (left: number, top: number) => ({ left, right: left + 24, top, bottom: top + 24 });

describe('menuPlace', () => {
  it('abre debajo del botón, alineado a su borde derecho', () => {
    expect(menuPlace(btn(600, 100), 180, 200, 1280, 800)).toEqual({ top: 126, left: 444 });
  });

  it('cerca del borde izquierdo se corre para quedar entero', () => {
    expect(menuPlace(btn(40, 100), 180, 200, 1280, 800)).toEqual({ top: 126, left: 8 });
  });

  it('nunca se sale por la derecha', () => {
    const at = menuPlace(btn(380, 100), 180, 200, 390, 800);
    expect(at.left + 180).toBeLessThanOrEqual(390 - 8);
  });

  it('sin lugar abajo, abre arriba del botón', () => {
    expect(menuPlace(btn(600, 700), 180, 200, 1280, 800)).toEqual({ top: 498, left: 444 });
  });

  it('en una ventana muy baja no queda por encima del borde', () => {
    expect(menuPlace(btn(600, 100), 180, 400, 1280, 300).top).toBe(8);
  });
});

const inside = (p: { top: number; left: number }, w: number, h: number, vw: number, vh: number) =>
  p.left >= 8 && p.top >= 8 && p.left + w <= vw - 8 && p.top + h <= vh - 8;

describe('menuPlaceNear (la flecha de un mensaje)', () => {
  it('alineado a la izquierda del botón (mensaje recibido)', () => {
    expect(menuPlaceNear(btn(300, 100), 220, 300, 1280, 800, { align: 'left', gap: 4 })).toEqual({ top: 128, left: 300, maxHeight: 784 });
  });

  it('sin lugar abajo ni arriba, se corre lo justo para quedar entero (no se corta el último ítem)', () => {
    const at = menuPlaceNear(btn(600, 300), 220, 500, 1280, 700);
    expect(inside(at, 220, 500, 1280, 700)).toBe(true);
  });

  const covers = (p: { top: number; left: number }, w: number, h: number, b: ReturnType<typeof btn>) =>
    p.left < b.right && p.left + w > b.left && p.top < b.bottom && p.top + h > b.top;

  it('sin lugar abajo ni arriba, va al costado y no tapa el botón (el mismo botón lo cierra)', () => {
    // Mensaje recibido (abre hacia la derecha): a la derecha de la flecha.
    const b = btn(600, 300);
    const right = menuPlaceNear(b, 220, 500, 1280, 700, { align: 'left', gap: 4 });
    expect(right.left).toBe(628);
    expect(covers(right, 220, 500, b)).toBe(false);
    expect(inside(right, 220, 500, 1280, 700)).toBe(true);
    // Mensaje propio (abre hacia la izquierda): a la izquierda.
    const left = menuPlaceNear(b, 220, 500, 1280, 700, { align: 'right', gap: 4 });
    expect(left.left).toBe(376);
    expect(covers(left, 220, 500, b)).toBe(false);
  });

  it('sin lugar a ningún costado (teléfono), queda entero aunque tape el botón', () => {
    const b = btn(180, 300);
    const at = menuPlaceNear(b, 260, 500, 390, 700, { align: 'left', gap: 4 });
    expect(inside(at, 260, 500, 390, 700)).toBe(true);
  });

  it('colgado de la cabecera (hang): si abajo no entra entero, queda debajo y se corre por dentro, sin tapar la cabecera', () => {
    // El ⋯ del chat en un teléfono de 360x740: la lista mide 700 y abajo quedan ~620.
    const b = { left: 300, right: 340, top: 60, bottom: 100 };
    expect(menuPlaceNear(b, 260, 700, 360, 740, { gap: 4, hang: true })).toEqual({ top: 104, left: 80, maxHeight: 628 });
    // Sin hang, sube y tapa la cabecera (para la flecha de un mensaje es lo mejor).
    expect(menuPlaceNear(b, 260, 700, 360, 740, { gap: 4 }).top).toBeLessThan(60);
    // Abajo casi no hay lugar: sigue abriendo arriba.
    const low = { left: 300, right: 340, top: 600, bottom: 640 };
    expect(menuPlaceNear(low, 260, 300, 360, 740, { gap: 4, hang: true }).top).toBe(296);
  });

  it('más alto que la ventana: ocupa la ventana, al costado del botón, y se corre por dentro', () => {
    expect(menuPlaceNear(btn(600, 300), 220, 900, 1280, 600)).toEqual({ top: 8, left: 378, maxHeight: 584 });
  });
});

describe('menuPlaceAt (clic derecho, en el puntero)', () => {
  it('la esquina de arriba a la izquierda en el punto', () => {
    expect(menuPlaceAt({ x: 340, y: 210 }, 220, 380, 1280, 800)).toEqual({ top: 210, left: 340, maxHeight: 784 });
  });

  it('cerca del borde derecho se abre hacia la izquierda; cerca de abajo, hacia arriba', () => {
    expect(menuPlaceAt({ x: 1200, y: 700 }, 220, 380, 1280, 800)).toEqual({ top: 320, left: 980, maxHeight: 784 });
  });

  it('en un teléfono queda entero dentro de la ventana', () => {
    for (const [x, y] of [
      [380, 830],
      [5, 5],
      [200, 420],
      [389, 10],
    ]) {
      const p = menuPlaceAt({ x, y }, 240, 420, 390, 844);
      expect(inside(p, 240, 420, 390, 844)).toBe(true);
    }
  });

  it('más alto que la ventana: arriba de todo, con la lista corriéndose por dentro', () => {
    const p = menuPlaceAt({ x: 100, y: 300 }, 220, 900, 1280, 500);
    expect(p).toEqual({ top: 8, left: 100, maxHeight: 484 });
  });
});
