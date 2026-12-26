import { describe, expect, it } from 'vitest';
import { getDb } from '@/lib/db';
import { createCompany } from '@/lib/crm';
import { importCompanies, importContacts } from '@/lib/crm-import';
import { makeUser } from './helpers';

/**
 * Una empresa cargada a mano con "www." en el dominio es la misma que la del
 * CSV sin "www." (el import limpia el dominio de la fila): no se duplica.
 */
async function companiesOf(userId: string) {
  return (await getDb()
    .prepare('SELECT id, domain FROM crm_companies WHERE user_id = ? ORDER BY created_at, id')
    .all(userId)) as Array<{ id: string; domain: string }>;
}

describe('Import: dominio con www. en la empresa existente', () => {
  it('contactos: se vinculan a la empresa con www. y no se crea otra', async () => {
    const u = await makeUser('impwww');
    const acme = await createCompany(u.id, { name: 'Acme', domain: 'www.Acme.io' });
    const res = await importContacts(u.id, [{ email: 'ana@acme.io', firstName: 'Ana', companyDomain: 'acme.io' }], 'skip');
    expect(res.created).toBe(1);
    const contact = (await getDb().prepare('SELECT company_id FROM crm_contacts WHERE user_id = ?').get(u.id)) as {
      company_id: string;
    };
    expect(contact.company_id).toBe(acme.id);
    expect(await companiesOf(u.id)).toEqual([{ id: acme.id, domain: 'www.Acme.io' }]);
  });

  it('empresas: la fila actualiza la empresa con www. en vez de crear otra', async () => {
    const u = await makeUser('impwwwc');
    const acme = await createCompany(u.id, { name: 'Acme', domain: 'www.acme.io' });
    const res = await importCompanies(u.id, [{ name: 'Acme Inc', domain: 'https://acme.io/' }], 'update');
    expect(res.created).toBe(0);
    expect(res.updated).toBe(1);
    const rows = await companiesOf(u.id);
    expect(rows.map((r) => r.id)).toEqual([acme.id]);
  });

  it('no matchea dominios que solo terminan igual', async () => {
    const u = await makeUser('impwwwn');
    await createCompany(u.id, { name: 'Other', domain: 'notacme.io' });
    const res = await importCompanies(u.id, [{ name: 'Acme', domain: 'acme.io' }], 'skip');
    expect(res.created).toBe(1);
    expect((await companiesOf(u.id)).length).toBe(2);
  });

  it('con alcance sin acceso a la empresa con www., no la ve ni la actualiza', async () => {
    const owner = await makeUser('impwwwo');
    const hidden = await createCompany(owner.id, { name: 'Acme', domain: 'www.acme.io', ownerId: owner.id });
    const res = await importCompanies(owner.id, [{ name: 'Hacked', domain: 'acme.io' }], 'update', {
      linkScope: ['someone-else'],
    });
    expect(res.updated).toBe(0);
    const row = (await getDb().prepare('SELECT name FROM crm_companies WHERE id = ?').get(hidden.id)) as { name: string };
    expect(row.name).toBe('Acme');
  });
});
