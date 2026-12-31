import { describe, expect, it } from 'vitest';
import { firstUrl, linkify, previewUrl } from '@/components/groups/wa/format';
import { parseWa } from '@/components/groups/wa/rich';
import { urlsIn } from '@/lib/wa-url-end';

/**
 * Un emoji pegado al final de un link ("https://example.com/promo🔥") no es del link, como en WhatsApp: el link abría
 * "…/promo%F0%9F%94%A5", una página que no existe, y la tarjeta y la pestaña Links pedían esa misma.
 */
const PROMO = 'https://example.com/promo';

describe('un emoji pegado no entra en el link', () => {
  it.each([
    ['mirá https://example.com/promo🔥 dale', '🔥 dale'],
    ['https://example.com/promo👍🏽', '👍🏽'],
    ['https://example.com/promo🇦🇷', '🇦🇷'],
    ['https://example.com/promo❤️', '❤️'],
    ['https://example.com/promo👨‍👩‍👧', '👨‍👩‍👧'],
    ['https://example.com/promo.😀', '.😀'],
    ['https://example.com/promo😀.', '😀.'],
  ])('%s', (text, rest) => {
    const parts = linkify(text);
    const link = parts.find((p) => p.href);
    expect(link).toEqual({ text: PROMO, href: PROMO });
    expect(parts.map((p) => p.text).join('')).toBe(text);
    expect(parts[parts.length - 1].text.endsWith(rest)).toBe(true);
    expect(firstUrl(text)).toBe(PROMO);
    expect(previewUrl(text)).toBe(PROMO);
    expect(urlsIn(text)).toEqual([PROMO]);
  });

  it('con www. también', () => {
    expect(linkify('www.example.com/promo🔥').find((p) => p.href)).toEqual({ text: 'www.example.com/promo', href: 'https://www.example.com/promo' });
  });

  it('un emoji en el medio corta el link ahí, como WhatsApp', () => {
    expect(linkify('https://example.com/a🔥b').find((p) => p.href)?.href).toBe('https://example.com/a');
  });

  it('en negrita, el formato sigue y el link sale sin el emoji', () => {
    const nodes = parseWa('*https://example.com/promo🔥*');
    expect(nodes).toEqual([{ kind: 'b', children: ['https://example.com/promo🔥'] }]);
    expect(linkify('https://example.com/promo🔥').find((p) => p.href)?.href).toBe(PROMO);
  });

  it('lo que no es emoji queda como estaba', () => {
    expect(linkify('https://es.wikipedia.org/wiki/Año_Nuevo').find((p) => p.href)?.href).toBe('https://es.wikipedia.org/wiki/Año_Nuevo');
    expect(linkify('https://example.com/ruta/中文').find((p) => p.href)?.href).toBe('https://example.com/ruta/中文');
    expect(linkify('https://example.com/a?x=1#top').find((p) => p.href)?.href).toBe('https://example.com/a?x=1#top');
    expect(urlsIn('https://example.com/a https://example.com/b')).toEqual(['https://example.com/a', 'https://example.com/b']);
  });
});
