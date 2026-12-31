import { describe, expect, it } from 'vitest';
import { textLinks } from '@/components/inbox/text-links';

/**
 * Los correos en texto de Inbox marcaban los links con una regla propia, más floja que la de
 * WhatsApp: "<https://x.com/a>" abría "https://x.com/a>", "…/wiki/Mercurio_(planeta)" perdía el ")", un emoji o una
 * comilla tipográfica quedaban adentro y "logo@2x.png" era un mailto.
 */
const hrefs = (text: string) => textLinks(text).filter((p) => p.href).map((p) => p.href);

describe('links en los correos en texto de Inbox', () => {
  it('el texto sigue entero', () => {
    const text = 'Hola, mirá <https://example.com/a?b=1> y (https://example.com/c). Saludos 🔥 +54 11 5555 0000';
    expect(textLinks(text).map((p) => p.text).join('')).toBe(text);
  });

  it('un link entre < > (correo en texto plano) no se lleva el ">"', () => {
    expect(hrefs('Confirmá acá: <https://example.com/confirm?id=7>')).toEqual(['https://example.com/confirm?id=7']);
    expect(hrefs('Ver <https://example.com/a>, <https://example.com/b>.')).toEqual(['https://example.com/a', 'https://example.com/b']);
  });

  it('un ")" que es del link se queda, el de la oración no', () => {
    expect(hrefs('Leé https://es.wikipedia.org/wiki/Mercurio_(planeta)')).toEqual(['https://es.wikipedia.org/wiki/Mercurio_(planeta)']);
    expect(hrefs('(ver https://example.com/a)')).toEqual(['https://example.com/a']);
  });

  it('comillas tipográficas, "…" y emoji cortan el link', () => {
    expect(hrefs('Mirá “https://example.com/promo”')).toEqual(['https://example.com/promo']);
    expect(hrefs('https://example.com/promo…')).toEqual(['https://example.com/promo']);
    expect(hrefs('https://example.com/promo🔥')).toEqual(['https://example.com/promo']);
  });

  it('un archivo con @ no es un mail; un mail sí', () => {
    expect(hrefs('te paso logo@2x.png')).toEqual([]);
    expect(hrefs('escribí a <ana@example.com>')).toEqual(['mailto:ana@example.com']);
  });

  it('www. sigue abriendo con https y los teléfonos quedan como texto', () => {
    expect(hrefs('www.example.com/precios.')).toEqual(['https://www.example.com/precios']);
    expect(textLinks('llamame al +54 11 5555 0000')).toEqual([{ text: 'llamame al +54 11 5555 0000' }]);
  });
});
