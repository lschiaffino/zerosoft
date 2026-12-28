import { describe, expect, it } from 'vitest';
import { splitShortLink } from '@/lib/utils';

describe('splitShortLink', () => {
  it('separa el dominio del slug y deja la barra con el slug', () => {
    expect(splitShortLink('go.acme.com/launch')).toEqual(['go.acme.com', '/launch']);
    expect(splitShortLink('localhost:3000/gh')).toEqual(['localhost:3000', '/gh']);
  });

  it('corta en la primera barra (un slug no lleva barras, pero no se pierde nada)', () => {
    expect(splitShortLink('go.acme.com/a/b')).toEqual(['go.acme.com', '/a/b']);
  });

  it('sin barra, todo es el slug', () => {
    expect(splitShortLink('launch')).toEqual(['', 'launch']);
  });
});
