import { describe, expect, it } from 'vitest';
import { cleanAccessList, splitAccessText } from '@/lib/send/access-list';

// Copiar destinatarios de Gmail u Outlook da "Nombre <email>, Otro <email>".
describe('Send: lista de acceso con "Nombre <email>"', () => {
  it('toma el email de cada destinatario con nombre', () => {
    expect(cleanAccessList(['Ana Pérez <ana@acme.com>, Bruno <bruno@beta.io>'])).toEqual({ entries: ['ana@acme.com', 'bruno@beta.io'], invalid: [] });
  });

  it('acepta nombres entre comillas, con coma o con @ adentro, y punto y coma de Outlook', () => {
    expect(cleanAccessList(['"Pérez, Ana" <Ana@Acme.com>; "ana@acme.com" <ana2@acme.com>']).entries).toEqual(['ana@acme.com', 'ana2@acme.com']);
  });

  it('acepta <email> sin nombre y mezclado con emails y dominios sueltos', () => {
    expect(cleanAccessList(['first@acme.com\n<ana@acme.com>\nBruno <bruno@beta.io>, beta.io'])).toEqual({ entries: ['first@acme.com', 'ana@acme.com', 'bruno@beta.io', 'beta.io'], invalid: [] });
  });

  it('lo que no es email ni dominio sigue siendo inválido', () => {
    expect(cleanAccessList(['Ana <no-es-email>']).invalid.length).toBeGreaterThan(0);
    expect(cleanAccessList(['hola mundo']).invalid).toEqual(['hola', 'mundo']);
  });

  it('el diálogo parte el texto igual que el servidor', () => {
    expect(splitAccessText('"Pérez, Ana" <ana@acme.com>, beta.io')).toEqual(['ana@acme.com', 'beta.io']);
  });
});
