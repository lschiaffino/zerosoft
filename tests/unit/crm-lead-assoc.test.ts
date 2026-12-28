import { describe, expect, it } from 'vitest';
import { createCompany, createContact, createPipeline, createStage, getDeal, mergeContacts } from '@/lib/crm';
import { mergeCompanies } from '@/lib/crm-company-merge';
import { getDb } from '@/lib/db';
import { convertLead, createLead, getLead, listLeads, updateLead } from '@/lib/crm-leads';
import { addLeadAssoc, LEAD_ASSOC_MAX, listLeadAssoc, removeLeadAssoc, setPrimaryLeadAssoc } from '@/lib/crm-lead-assoc';
import { makeScope } from '@/lib/crm-visibility';
import { makeUser } from './helpers';

/** Varios contactos y empresas por lead: el principal (crm_leads.contact_id / company_id) y los demás. Datos inventados. */
async function setup(label: string) {
  const u = await makeUser(label);
  const a = await createContact(u.id, { firstName: 'Ana', email: `ana-${label}@client.test` });
  const b = await createContact(u.id, { firstName: 'Beto', email: `beto-${label}@client.test` });
  const c = await createContact(u.id, { firstName: 'Caro', email: `caro-${label}@client.test` });
  const x = await createCompany(u.id, { name: 'Acme', domain: `acme-${label}.test` });
  const y = await createCompany(u.id, { name: 'Bolt', domain: `bolt-${label}.test` });
  const lead = await createLead(u.id, { name: `Lead ${label}` });
  return { u, a, b, c, x, y, lead };
}
const ids = async (ws: string, leadId: string, kind: 'contact' | 'company' = 'contact') =>
  (await listLeadAssoc(ws, leadId, kind)).records.map((r) => `${r.id}${r.primary ? '*' : ''}`);

describe('contactos y empresas de un lead', () => {
  it('el primero queda como principal; los demás se suman en orden y no se repiten', async () => {
    const { u, a, b, c, lead } = await setup('la-add');
    expect(await addLeadAssoc(u.id, lead.id, 'contact', a.id)).toEqual({ added: true, primary: true });
    expect((await getLead(u.id, lead.id))?.contact_id).toBe(a.id);
    expect(await addLeadAssoc(u.id, lead.id, 'contact', b.id)).toEqual({ added: true, primary: false });
    expect(await addLeadAssoc(u.id, lead.id, 'contact', c.id)).toEqual({ added: true, primary: false });
    expect(await addLeadAssoc(u.id, lead.id, 'contact', b.id)).toEqual({ added: false, primary: false });
    expect(await addLeadAssoc(u.id, lead.id, 'contact', a.id)).toEqual({ added: false, primary: true });
    const list = await listLeadAssoc(u.id, lead.id, 'contact');
    expect(list.hidden).toBe(0);
    expect(list.records.map((r) => [r.name, r.primary])).toEqual([
      ['Ana', true],
      ['Beto', false],
      ['Caro', false],
    ]);
    expect(list.records[0].meta).toBe('ana-la-add@client.test');
  });

  it('empresas: mismas reglas, con el dominio como dato', async () => {
    const { u, x, y, lead } = await setup('la-co');
    await addLeadAssoc(u.id, lead.id, 'company', x.id);
    await addLeadAssoc(u.id, lead.id, 'company', y.id);
    const list = await listLeadAssoc(u.id, lead.id, 'company');
    expect(list.records.map((r) => [r.name, r.meta, r.primary])).toEqual([
      ['Acme', 'acme-la-co.test', true],
      ['Bolt', 'bolt-la-co.test', false],
    ]);
    expect((await getLead(u.id, lead.id))?.company_id).toBe(x.id);
  });

  it('quitar el principal asciende al más antiguo de los demás; quitar el último deja el lead sin contacto', async () => {
    const { u, a, b, c, lead } = await setup('la-remove');
    for (const r of [a, b, c]) await addLeadAssoc(u.id, lead.id, 'contact', r.id);
    expect(await removeLeadAssoc(u.id, lead.id, 'contact', a.id)).toBe(true);
    expect(await ids(u.id, lead.id)).toEqual([`${b.id}*`, c.id]);
    expect(await removeLeadAssoc(u.id, lead.id, 'contact', c.id)).toBe(true);
    expect(await removeLeadAssoc(u.id, lead.id, 'contact', c.id)).toBe(false);
    expect(await removeLeadAssoc(u.id, lead.id, 'contact', b.id)).toBe(true);
    expect(await ids(u.id, lead.id)).toEqual([]);
    expect((await getLead(u.id, lead.id))?.contact_id).toBeNull();
    expect(await getDb().prepare('SELECT COUNT(*) AS n FROM crm_lead_contacts WHERE lead_id = ?').get(lead.id)).toEqual({ n: 0 });
  });

  it('cambiar el principal: el que estaba pasa a ser uno de los demás', async () => {
    const { u, a, b, c, lead } = await setup('la-primary');
    for (const r of [a, b]) await addLeadAssoc(u.id, lead.id, 'contact', r.id);
    expect(await setPrimaryLeadAssoc(u.id, lead.id, 'contact', b.id)).toBe(true);
    expect(await ids(u.id, lead.id)).toEqual([`${b.id}*`, a.id]);
    expect(await setPrimaryLeadAssoc(u.id, lead.id, 'contact', c.id)).toBe(false);
  });

  it('cambiar el principal desde el lead (PATCH) no lo deja repetido entre los demás', async () => {
    const { u, a, b, lead } = await setup('la-patch');
    for (const r of [a, b]) await addLeadAssoc(u.id, lead.id, 'contact', r.id);
    await updateLead(u.id, lead.id, { contactId: b.id });
    expect(await ids(u.id, lead.id)).toEqual([`${b.id}*`]);
  });

  it('el lead aparece en la ficha de cada uno de sus contactos y empresas', async () => {
    const { u, a, b, c, x, y, lead } = await setup('la-filter');
    for (const r of [a, b]) await addLeadAssoc(u.id, lead.id, 'contact', r.id);
    for (const r of [x, y]) await addLeadAssoc(u.id, lead.id, 'company', r.id);
    expect((await listLeads(u.id, { contactId: b.id })).rows.map((r) => r.id)).toEqual([lead.id]);
    expect((await listLeads(u.id, { contactId: b.id })).total).toBe(1);
    expect((await listLeads(u.id, { contactId: c.id })).rows).toEqual([]);
    expect((await listLeads(u.id, { companyId: y.id })).rows.map((r) => r.id)).toEqual([lead.id]);
  });

  it('convertir el lead lleva al deal todos sus contactos y empresas', async () => {
    const { u, a, b, x, y, lead } = await setup('la-convert');
    for (const r of [a, b]) await addLeadAssoc(u.id, lead.id, 'contact', r.id);
    for (const r of [x, y]) await addLeadAssoc(u.id, lead.id, 'company', r.id);
    const p = await createPipeline(u.id, 'Ventas');
    const stage = (await createStage(u.id, p.id, { name: 'Intro', probability: 10 }))!;
    const res = await convertLead(u.id, lead.id, { pipelineId: p.id, stageId: stage.id });
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    const deal = await getDeal(u.id, res.dealId);
    expect(deal?.contacts.map((c) => c.id).sort()).toEqual([a.id, b.id].sort());
    expect(deal?.company?.id).toBe(x.id);
    expect(deal?.companies.map((c) => c.id).sort()).toEqual([x.id, y.id].sort());
  });

  it('aislado por workspace: ni contactos ni leads de otro', async () => {
    const { u, a, lead } = await setup('la-iso');
    const other = await setup('la-iso2');
    await expect(addLeadAssoc(u.id, lead.id, 'contact', other.a.id)).rejects.toMatchObject({ code: 'invalid_contact' });
    await expect(addLeadAssoc(u.id, lead.id, 'company', other.x.id)).rejects.toMatchObject({ code: 'invalid_company' });
    expect(await addLeadAssoc(other.u.id, lead.id, 'contact', other.a.id)).toBeNull();
    expect(await removeLeadAssoc(other.u.id, lead.id, 'contact', a.id)).toBeNull();
    expect(await setPrimaryLeadAssoc(other.u.id, lead.id, 'contact', a.id)).toBeNull();
    await addLeadAssoc(u.id, lead.id, 'contact', a.id);
    expect(await listLeadAssoc(other.u.id, lead.id, 'contact')).toEqual({ records: [], hidden: 0 });
  });

  it('con visibilidad restringida, los que la persona no ve no se listan: solo se cuentan', async () => {
    const u = await makeUser('la-scope');
    const mine = await createContact(u.id, { firstName: 'Mía', email: 'mia-la@client.test', ownerId: u.id });
    const other = await createContact(u.id, { firstName: 'Oculta', email: 'oculta-la@client.test', ownerId: u.id });
    const lead = await createLead(u.id, { name: 'Con privados' });
    await addLeadAssoc(u.id, lead.id, 'contact', mine.id);
    await addLeadAssoc(u.id, lead.id, 'contact', other.id);
    expect(await listLeadAssoc(u.id, lead.id, 'contact', makeScope(['otra-persona']))).toEqual({ records: [], hidden: 2 });
    const all = await listLeadAssoc(u.id, lead.id, 'contact', makeScope([u.id]));
    expect(all.records.map((r) => r.name)).toEqual(['Mía', 'Oculta']);
  });

  it('al fusionar contactos o empresas, los leads del descartado pasan al que queda sin repetirlo', async () => {
    const { u, a, b, c, x, y } = await setup('la-merge');
    const asPrimary = await createLead(u.id, { name: 'B principal' });
    const both = await createLead(u.id, { name: 'A principal, B extra' });
    const asExtra = await createLead(u.id, { name: 'B extra' });
    await addLeadAssoc(u.id, asPrimary.id, 'contact', b.id);
    await addLeadAssoc(u.id, both.id, 'contact', a.id);
    await addLeadAssoc(u.id, both.id, 'contact', b.id);
    await addLeadAssoc(u.id, asExtra.id, 'contact', c.id);
    await addLeadAssoc(u.id, asExtra.id, 'contact', b.id);
    await mergeContacts(u.id, a.id, b.id);
    expect(await ids(u.id, asPrimary.id)).toEqual([`${a.id}*`]);
    expect(await ids(u.id, both.id)).toEqual([`${a.id}*`]);
    expect(await ids(u.id, asExtra.id)).toEqual([`${c.id}*`, a.id]);

    await addLeadAssoc(u.id, both.id, 'company', x.id);
    await addLeadAssoc(u.id, both.id, 'company', y.id);
    await mergeCompanies(u.id, x.id, y.id);
    expect(await ids(u.id, both.id, 'company')).toEqual([`${x.id}*`]);
  });

  it(`hasta ${LEAD_ASSOC_MAX} por lead`, async () => {
    const { u, a, b, lead } = await setup('la-max');
    await addLeadAssoc(u.id, lead.id, 'contact', a.id);
    const db = getDb();
    // Los demás tienen que existir para ocupar lugar: contactos inventados.
    for (let i = 0; i < LEAD_ASSOC_MAX - 1; i++) {
      const extra = await createContact(u.id, { firstName: `Extra ${i}`, email: `extra-${i}-la-max@client.test` });
      await db.prepare('INSERT INTO crm_lead_contacts (lead_id, contact_id, user_id) VALUES (?, ?, ?)').run(lead.id, extra.id, u.id);
    }
    await expect(addLeadAssoc(u.id, lead.id, 'contact', b.id)).rejects.toMatchObject({ code: 'lead_too_many_contacts' });
  });
});
