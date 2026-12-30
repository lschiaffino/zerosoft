import { describe, expect, it } from 'vitest';
import { bulkColumns, normalizeHeader } from '@/lib/sign/bulk-csv';

const ROLES = [
  { key: 'client', name: 'Client', role: 'signer' },
  { key: 'mgr', name: 'Account Manager', role: 'signer' },
];

describe('Sign: encabezado "E-mail" en el CSV masivo', () => {
  it('normaliza e-mail como email', () => {
    expect(normalizeHeader('E-mail')).toBe('email');
    expect(normalizeHeader('E_Mail')).toBe('email');
    expect(normalizeHeader('Account Manager e-mail')).toBe('account manager email');
  });

  it('una lista con Name y E-mail completa el primer rol', () => {
    const c = bulkColumns(ROLES, ['Name', 'E-mail']);
    expect(c.roles).toEqual({ client: { name: 0, email: 1 } });
    expect(c.incomplete).toEqual([]);
  });

  it('"<rol> e-mail" completa ese rol', () => {
    const c = bulkColumns(ROLES, ['name', 'email', 'Account Manager name', 'Account Manager E-mail']);
    expect(c.roles.mgr).toEqual({ name: 2, email: 3 });
  });

  it('no toca palabras que solo contienen "e mail"', () => {
    expect(normalizeHeader('Name mail')).toBe('name mail');
    expect(normalizeHeader('Spare-mail')).toBe('spare mail');
  });
});
