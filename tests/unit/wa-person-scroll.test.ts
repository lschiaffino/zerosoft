import { describe, expect, it } from 'vitest';
import { isPersonScroll, SCROLL_INTENT_MS } from '@/components/groups/wa/stuck-days';

/**
 * La fecha pegada arriba de la conversación (Lines e Inbox) se ve solo cuando la persona desplaza, como WhatsApp Web.
 * El scroll que hace la app sola (abrir el chat abajo de todo, una foto que carga) no la muestra.
 */
describe('isPersonScroll', () => {
  it('sin rueda, dedo ni tecla antes: el scroll es de la app y la fecha no se muestra', () => {
    expect(isPersonScroll(false, null, 5_000)).toBe(false);
  });

  it('la rueda o el dedo recién: es de la persona', () => {
    expect(isPersonScroll(false, 1_000, 1_000)).toBe(true);
    expect(isPersonScroll(false, 1_000, 1_000 + SCROLL_INTENT_MS - 1)).toBe(true);
  });

  it('un toque viejo no cuenta: un scroll de la app un rato después no muestra la fecha', () => {
    expect(isPersonScroll(false, 1_000, 1_000 + SCROLL_INTENT_MS)).toBe(false);
    expect(isPersonScroll(false, 1_000, 60_000)).toBe(false);
  });

  it('ya desplazando (la inercia del dedo): sigue aunque el último toque sea viejo', () => {
    expect(isPersonScroll(true, null, 5_000)).toBe(true);
    expect(isPersonScroll(true, 1_000, 60_000)).toBe(true);
  });

  it('un reloj que vuelve atrás no cuenta como toque', () => {
    expect(isPersonScroll(false, 5_000, 4_000)).toBe(false);
  });
});
