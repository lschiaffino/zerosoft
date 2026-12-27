import { describe, expect, it } from 'vitest';
import { toastBottom } from '@/lib/toast-lift';

/** Una caja de escribir de mentira con su rectángulo en pantalla. */
const box = (top: number, height: number, width = 390) => ({ getBoundingClientRect: () => ({ top, bottom: top + height, height, width }) });
const doc = (...els: Array<ReturnType<typeof box>>) => ({ querySelectorAll: () => els }) as unknown as Pick<Document, 'querySelectorAll'>;

describe('toastBottom: el aviso no tapa la caja de escribir en el teléfono', () => {
  it('a 390 con la caja de Lines abajo, se para 8 px arriba de ella', () => {
    expect(toastBottom({ innerWidth: 390, innerHeight: 844 }, doc(box(744, 100)))).toBe(108);
  });

  it('en la compu queda donde siempre', () => {
    expect(toastBottom({ innerWidth: 1280, innerHeight: 800 }, doc(box(700, 100, 680)))).toBeUndefined();
  });

  it('sin caja a la vista (oculta o fuera de pantalla), queda donde siempre', () => {
    expect(toastBottom({ innerWidth: 390, innerHeight: 844 }, doc())).toBeUndefined();
    expect(toastBottom({ innerWidth: 390, innerHeight: 844 }, doc(box(0, 0, 0)))).toBeUndefined();
    expect(toastBottom({ innerWidth: 390, innerHeight: 844 }, doc(box(900, 100)))).toBeUndefined();
  });

  it('con dos cajas (Lines e Inbox), la más alta manda; nunca menos que el margen de siempre', () => {
    expect(toastBottom({ innerWidth: 390, innerHeight: 844 }, doc(box(744, 100), box(700, 144)))).toBe(152);
    expect(toastBottom({ innerWidth: 390, innerHeight: 844 }, doc(box(840, 4)))).toBe(16);
  });
});
