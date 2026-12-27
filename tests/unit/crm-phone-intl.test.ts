/**
 * Teléfonos al formato internacional por país (lib/crm-phone-intl.ts) y su tipo
 * en Calidad de datos: el país del registro o de la empresa del contacto, el 0
 * de larga distancia, el 00, Argentina con 15, y sin país no se adivina.
 * Números inventados.
 */
import { describe, expect, it } from 'vitest';
import { countryIso, internationalPhone } from '@/lib/crm-phone-intl';
import { applyFixes, checkField, formattingIssues } from '@/lib/crm-data-quality';
import { createCompany, createContact } from '@/lib/crm';
import { getDb } from '@/lib/db';
import { makeUser } from './helpers';

describe('countryIso', () => {
  it('códigos ISO y nombres en inglés, español y portugués', () => {
    expect(countryIso('AR')).toBe('AR');
    expect(countryIso('ar')).toBe('AR');
    expect(countryIso('Argentina')).toBe('AR');
    expect(countryIso('  méxico ')).toBe('MX');
    expect(countryIso('Brasil')).toBe('BR');
    expect(countryIso('Brazil')).toBe('BR');
    expect(countryIso('Estados Unidos')).toBe('US');
    expect(countryIso('United States')).toBe('US');
    expect(countryIso('EE. UU.')).toBe('US');
    expect(countryIso('USA')).toBe('US');
    expect(countryIso('España')).toBe('ES');
    expect(countryIso('Alemanha')).toBe('DE');
    expect(countryIso('UK')).toBe('GB');
  });
  it('lo que no es un país', () => {
    expect(countryIso('')).toBeNull();
    expect(countryIso(null)).toBeNull();
    expect(countryIso('ZZ')).toBeNull();
    expect(countryIso('Narnia')).toBeNull();
  });
});

describe('internationalPhone', () => {
  it('suma el código y saca el 0 de larga distancia', () => {
    expect(internationalPhone('011 4555-1234', 'Argentina')).toBe('+54 1145551234');
    expect(internationalPhone('(11) 4555-1234', 'AR')).toBe('+54 1145551234');
    expect(internationalPhone('030 1234567', 'Germany')).toBe('+49 301234567');
    expect(internationalPhone('(415) 555-0100', 'US')).toBe('+1 4155550100');
    expect(internationalPhone('612 345 678', 'Spain')).toBe('+34 612345678');
    expect(internationalPhone('(11) 91234-5678', 'Brasil')).toBe('+55 11912345678');
    expect(internationalPhone('55 1234 5678', 'México')).toBe('+52 5512345678');
  });
  it('Italia conserva el 0', () => {
    expect(internationalPhone('06 1234 5678', 'Italy')).toBe('+39 0612345678');
  });
  it('ya con el código sin +, o con 00', () => {
    expect(internationalPhone('1 415 555 0100', 'US')).toBe('+1 4155550100');
    expect(internationalPhone('54 11 4555 1234', 'Argentina')).toBe('+54 1145551234');
    expect(internationalPhone('0054 11 4555 1234', null)).toBe('+54 1145551234');
    expect(internationalPhone('0044 20 7946 0958', 'Argentina')).toBe('+44 2079460958');
  });
  it('Argentina: celular con 15 → 9 + área + número, solo si no es ambiguo', () => {
    expect(internationalPhone('011 15 4555-1234', 'Argentina')).toBe('+54 91145551234');
    expect(internationalPhone('0351 15 555-1234', 'Argentina')).toBe('+54 93515551234');
    // Un largo que no es de Argentina no se adivina.
    expect(internationalPhone('4555-1234', 'Argentina')).toBeNull();
  });
  it('conserva la extensión', () => {
    expect(internationalPhone('(415) 555-0100 ext. 12', 'US')).toBe('+1 4155550100 ext. 12');
  });
  it('sin país, ya internacional o sin arreglo seguro: null', () => {
    expect(internationalPhone('011 4555-1234', '')).toBeNull();
    expect(internationalPhone('011 4555-1234', 'Narnia')).toBeNull();
    expect(internationalPhone('+54 11 4555-1234', 'Argentina')).toBeNull();
    expect(internationalPhone('123', 'US')).toBeNull();
    expect(internationalPhone('0 21 11 91234 5678', 'Brasil')).toBeNull();
  });
});

describe('checkField con país', () => {
  it('un teléfono sin código de país es phone_format con su sugerencia', () => {
    expect(checkField('contact', 'phone', '011 4555-1234', 'Argentina')).toEqual({ kind: 'phone_format', suggestion: '+54 1145551234' });
    expect(checkField('company', 'phone', '(415) 555-0100', 'US')).toEqual({ kind: 'phone_format', suggestion: '+1 4155550100' });
    // Sin país sigue como antes.
    expect(checkField('contact', 'phone', '011 4555-1234')).toBeNull();
    // Inválido manda sobre el formato.
    expect(checkField('contact', 'phone', 'N/A', 'Argentina')).toEqual({ kind: 'phone_invalid', suggestion: null });
  });
});

describe('phone_format en formattingIssues y applyFixes', () => {
  it('usa el país del registro o el de la empresa del contacto, y corrige todos', async () => {
    const owner = await makeUser('dq-intl');
    const co = await createCompany(owner.id, { name: 'Intl Co', domain: 'intl-dq.test' });
    const a = await createContact(owner.id, { firstName: 'Ana', lastName: 'Paz', email: 'a-intl@dq.test' });
    const b = await createContact(owner.id, { firstName: 'Bea', lastName: 'Sol', email: 'b-intl@dq.test' });
    const c = await createContact(owner.id, { firstName: 'Cleo', lastName: 'Mar', email: 'c-intl@dq.test' });
    const db = getDb();
    await db.prepare("UPDATE crm_companies SET country = 'Brasil', phone = '(11) 3333-4444' WHERE id = ?").run(co.id);
    await db.prepare("UPDATE crm_contacts SET country = 'Argentina', phone = '011 4555-1234' WHERE id = ?").run(a.id);
    // Sin país propio: toma el de su empresa.
    await db.prepare("UPDATE crm_contacts SET country = '', company_id = ?, phone = '(11) 91234-5678' WHERE id = ?").run(co.id, b.id);
    // Sin país en ningún lado: no se adivina.
    await db.prepare("UPDATE crm_contacts SET country = '', phone = '011 4555-9999' WHERE id = ?").run(c.id);

    const issues = (await formattingIssues(owner.id)).filter((i) => i.kind === 'phone_format');
    const byId = Object.fromEntries(issues.map((i) => [i.id, i.suggestion]));
    expect(byId).toEqual({ [a.id]: '+54 1145551234', [b.id]: '+55 11912345678', [co.id]: '+55 1133334444' });

    expect(await applyFixes(owner.id, { kind: 'phone_format' }, 'admin@dq.test')).toEqual({ fixed: 3, failed: 0 });
    const phone = async (table: string, id: string) => ((await db.prepare(`SELECT phone FROM ${table} WHERE id = ?`).get(id)) as { phone: string }).phone;
    expect(await phone('crm_contacts', a.id)).toBe('+54 1145551234');
    expect(await phone('crm_contacts', b.id)).toBe('+55 11912345678');
    expect(await phone('crm_companies', co.id)).toBe('+55 1133334444');
    expect(await phone('crm_contacts', c.id)).toBe('011 4555-9999');
    expect((await formattingIssues(owner.id)).filter((i) => i.kind === 'phone_format')).toEqual([]);
  });
});
