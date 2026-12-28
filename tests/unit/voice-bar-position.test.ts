import { describe, expect, it } from 'vitest';
import { BAR, MARGIN, fitsFrame, insetPosition, pickBarPosition, type Box } from '@/components/voice/bar-position';

const box = (top: number, left: number, width: number, height: number): Box => ({ top, left, right: left + width, bottom: top + height });
const always = () => true;

describe('pickBarPosition (botón de dictar)', () => {
  it('fuera de un diálogo va arriba a la derecha del campo si hay lugar', () => {
    const field = box(200, 20, 350, 40);
    const pos = pickBarPosition({ field, vw: 390, vh: 844, inset: false, modal: null, blocked: [], free: always });
    expect(pos).toEqual({ top: 200 - BAR - 8, left: 370 - BAR, inset: false });
  });

  it('en un diálogo a 390 no se apoya sobre el borde entre el campo y el pie de botones', () => {
    // Diálogo de 390: el último campo termina 20px arriba del pie (el relleno del cuerpo).
    const modal = box(100, 0, 390, 400);
    const field = box(380, 20, 350, 80);
    const foot = box(field.bottom + 20, 0, 390, 60);
    // Arriba del campo hay otro campo (DOM: no libre); abajo solo el relleno del cuerpo y el pie.
    const free = (c: { top: number }) => c.top > field.bottom;
    // Antes iba abajo a la derecha, sobre el borde del pie. Sin otro lugar, no se muestra (el atajo sigue).
    expect(pickBarPosition({ field, vw: 390, vh: 844, inset: false, modal, blocked: [foot], free })).toBeNull();
    // Sin el pie bloqueado habría caído encima del borde: es el caso que se arregla.
    const old = pickBarPosition({ field, vw: 390, vh: 844, inset: false, modal, blocked: [], free })!;
    expect(old.top + BAR).toBeGreaterThan(foot.top);
  });

  it('nunca va dentro de un campo de formulario o de diálogo (no tapa el campo enfocado)', () => {
    // Contacto nuevo a 1280 (ventana rápida): el título no tiene lugar libre afuera.
    const modal = box(120, 340, 600, 300);
    const field = box(180, 360, 560, 36);
    const foot = box(370, 340, 600, 50);
    for (const vw of [1280, 390]) {
      const pos = pickBarPosition({ field, vw, vh: 844, inset: false, modal, blocked: [foot], free: () => false });
      expect(pos).toBeNull();
    }
  });

  it('con lugar afuera nunca toca el pie, con el margen', () => {
    const modal = box(100, 0, 390, 400);
    const field = box(300, 20, 350, 40);
    const foot = box(field.bottom + 40, 0, 390, 60);
    const pos = pickBarPosition({ field, vw: 390, vh: 844, inset: false, modal, blocked: [foot], free: (c) => c.top > field.bottom })!;
    expect(pos.inset).toBe(false);
    expect(pos.top + BAR + MARGIN).toBeLessThanOrEqual(foot.top);
  });

  it('en un diálogo con lugar libre abajo (lejos del pie) sigue afuera', () => {
    const modal = box(100, 0, 390, 500);
    const field = box(200, 20, 350, 40);
    const foot = box(540, 0, 390, 60);
    const free = (c: { top: number }) => c.top > field.bottom;
    const pos = pickBarPosition({ field, vw: 390, vh: 844, inset: false, modal, blocked: [foot], free });
    expect(pos).toEqual({ top: field.bottom + 8, left: field.right - BAR, inset: false });
  });

  it('fuera de un diálogo, si nada entra, no se muestra', () => {
    const field = box(200, 20, 350, 40);
    expect(pickBarPosition({ field, vw: 390, vh: 844, inset: false, modal: null, blocked: [], free: () => false })).toBeNull();
  });

  it('el campo del chat (inset) siempre va adentro, abajo a la derecha', () => {
    const field = box(700, 10, 370, 40);
    const pos = pickBarPosition({ field, vw: 390, vh: 844, inset: true, modal: null, blocked: [], free: () => false });
    expect(pos).toEqual({ ...insetPosition(field), inset: true });
    expect(pos!.top).toBe(708);
  });
});

describe('fitsFrame', () => {
  it('descarta lo que sale del diálogo o toca un borde bloqueado con el margen', () => {
    const modal = box(100, 0, 390, 400);
    const frame = { vw: 390, vh: 844, modal, blocked: [box(450, 0, 390, 50)] };
    expect(fitsFrame({ top: 90, left: 20 }, frame)).toBe(false);
    expect(fitsFrame({ top: 450 - BAR - MARGIN + 1, left: 20 }, frame)).toBe(false);
    expect(fitsFrame({ top: 450 - BAR - MARGIN, left: 20 }, frame)).toBe(true);
  });
});
