import { describe, expect, it } from 'vitest';
import { matchesQuery } from '@/lib/fleet/types';

describe('matchesQuery', () => {
  const fields = ['Fix login redirect loop', 42, 'octo-fake', 'agent/fix-login', 'acme/web'];
  it('sin texto deja pasar todo', () => {
    expect(matchesQuery('', fields)).toBe(true);
    expect(matchesQuery('   ', fields)).toBe(true);
  });
  it('pide todas las palabras, sin mayúsculas', () => {
    expect(matchesQuery('LOGIN octo', fields)).toBe(true);
    expect(matchesQuery('login robot', fields)).toBe(false);
  });
  it('encuentra por número, con o sin #', () => {
    expect(matchesQuery('#42', fields)).toBe(true);
    expect(matchesQuery('42', fields)).toBe(true);
    expect(matchesQuery('#43', fields)).toBe(false);
  });
  it('ignora tildes y campos vacíos', () => {
    expect(matchesQuery('configuracion', ['Configuración', null, undefined])).toBe(true);
  });
});
