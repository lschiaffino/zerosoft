/** Export de leads, productos, quotes y objetos propios: formato para leer, permiso de exportar, visibilidad y permisos por campo. */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';
import type { UserRow } from '@/lib/db';
import { createContact, createCustomField, createDeal, createPipeline, createStage } from '@/lib/crm';
import { addMember, createTeam } from '@/lib/teams';
import { setMemberVisibility } from '@/lib/crm-visibility';
import { setFieldPermissions } from '@/lib/crm-field-perms';
import { createLead, ensureLeadStages, listLeadsView } from '@/lib/crm-leads';
import { addLineItem, createProduct, createQuote } from '@/lib/crm-products';
import { createObject, createRecord, listRecordsView, objectEntity } from '@/lib/crm-objects';
import { isRecordExportEntity, leadViewFilter } from '@/lib/crm-export-records';
import enCrm from '@/messages/en/crm.json';
import { makeUser } from './helpers';

const session = vi.hoisted(() => ({ user: null as null | Record<string, unknown> }));
vi.mock('@/lib/session', () => ({
  getCurrentUser: async () => session.user,
  realUserId: (u: { id: string; actingUser?: { id: string } }) => u.actingUser?.id ?? u.id,
  isWorkspaceAdmin: (u: { role: string }) => u.role === 'owner' || u.role === 'admin',
}));

/** Un `t` como el de next-intl sobre los mensajes reales en inglés (getTranslations no corre en vitest). */
function enT() {
  const lookup = (key: string): unknown => key.split('.').reduce<unknown>((o, k) => (o && typeof o === 'object' ? (o as Record<string, unknown>)[k] : undefined), enCrm);
  return Object.assign((key: string) => {
    const v = lookup(key);
    return typeof v === 'string' ? v : key;
  }, { has: (key: string) => typeof lookup(key) === 'string' });
}
vi.mock('next-intl/server', () => ({ getTranslations: async () => enT() }));

const exportRoute = await import('@/app/api/crm/export/route');

beforeEach(() => {
  session.user = null;
});

function actAs(owner: UserRow, person: UserRow, role: 'owner' | 'member', caps: string[] = []) {
  session.user =
    person.id === owner.id
      ? { ...owner, role: 'owner', apps: '*', caps: [], team: null }
      : { ...owner, actingUser: person, role, apps: '*', caps, team: null };
}

const get = (url: string) => new NextRequest(url, { headers: { 'accept-language': 'en' } }) as never;

/** El CSV como filas de celdas (sin BOM; las celdas de los tests no llevan comas ni comillas). */
async function csv(res: Response): Promise<string[][]> {
  const text = (await res.text()).replace(/^﻿/, '');
  return text.trim().split(/\r\n/).map((l) => l.split(','));
}

/** Una fila como objeto encabezado → celda. */
const byHeader = (rows: string[][], i: number) => Object.fromEntries(rows[0].map((h, j) => [h, rows[i][j]]));

async function workspace() {
  const owner = await makeUser('rcx-own');
  const m1 = await makeUser('rcx-m1');
  const m2 = await makeUser('rcx-m2');
  const team = await createTeam(owner.id, 'Sales');
  await addMember(team.id, m1.id, 'member');
  await addMember(team.id, m2.id, 'member');
  return { owner, m1, m2 };
}

describe('export de leads, productos, quotes y objetos propios', () => {
  it('reconoce las entidades nuevas y rechaza lo demás', () => {
    expect(isRecordExportEntity('leads')).toBe(true);
    expect(isRecordExportEntity('obj:3f2a-91')).toBe(true);
    expect(isRecordExportEntity('obj:')).toBe(false);
    expect(isRecordExportEntity('obj:a b')).toBe(false);
    expect(isRecordExportEntity('contacts')).toBe(false);
  });

  it('sin el permiso de exportar, un member no baja nada; formatos y parámetros que no aplican son 400', async () => {
    const { owner, m1 } = await workspace();
    actAs(owner, m1, 'member');
    expect((await exportRoute.GET(get('http://x/api/crm/export?entity=leads&format=csv'))).status).toBe(403);
    actAs(owner, owner, 'owner');
    expect((await exportRoute.GET(get('http://x/api/crm/export?entity=leads&format=json'))).status).toBe(400);
    expect((await exportRoute.GET(get('http://x/api/crm/export?entity=products&format=csv&columns=name'))).status).toBe(400);
    expect((await exportRoute.GET(get('http://x/api/crm/export?entity=quotes&format=csv&layout=raw'))).status).toBe(400);
    expect((await exportRoute.GET(get('http://x/api/crm/export?entity=obj:nope&format=csv'))).status).toBe(404);
    const xlsx = await exportRoute.GET(get('http://x/api/crm/export?entity=products&format=xlsx'));
    expect(xlsx.status).toBe(200);
    expect(xlsx.headers.get('content-type')).toContain('spreadsheetml');
  });

  it('leads: nombres en lugar de ids, etapa y su tipo, fuente con su nombre, campos propios', async () => {
    const { owner } = await workspace();
    const stages = await ensureLeadStages(owner.id);
    await createCustomField(owner.id, { entity: 'leads', name: 'budget', label: 'Budget', type: 'number' });
    const contact = await createContact(owner.id, { firstName: 'Ana', lastName: 'Ruiz', email: 'ana@rcx.test' });
    await createLead(owner.id, { name: 'Ana at Acme', contactId: contact.id, stageId: stages[0].id, source: 'referral', custom: { budget: 5000 } });
    actAs(owner, owner, 'owner');
    const res = await exportRoute.GET(get('http://x/api/crm/export?entity=leads&format=csv'));
    expect(res.status).toBe(200);
    expect(res.headers.get('content-disposition')).toMatch(/crm-leads-\d{4}-\d{2}-\d{2}\.csv/);
    const rows = await csv(res);
    expect(rows[0].slice(0, 2)).toEqual(['Lead ID', 'Lead name']);
    expect(rows).toHaveLength(2);
    const row = byHeader(rows, 1);
    expect(row['Lead name']).toBe('Ana at Acme');
    expect(row['Stage']).toBe(stages[0].name);
    expect(row['Stage type']).toBe('Open');
    expect(row['Source']).toBe('Referral');
    expect(row['Contact']).toBe('Ana Ruiz');
    expect(row['Contact email']).toBe('ana@rcx.test');
    expect(row['Budget']).toBe('5000');
  });

  it('productos y quotes: precios como números, estado y frecuencia con su nombre, líneas en una celda', async () => {
    const { owner } = await workspace();
    const product = await createProduct(owner.id, { name: 'Pro plan', sku: 'PRO-1', price: 120, currency: 'USD', recurring: 'monthly', taxPct: 21 });
    await createProduct(owner.id, { name: 'Old plan', price: 10, active: false });
    const p = await createPipeline(owner.id, 'Sales');
    const st = (await createStage(owner.id, p.id, { name: 'Proposal', probability: 50 }))!;
    const deal = await createDeal(owner.id, { pipelineId: p.id, stageId: st.id, name: 'Acme renewal', amount: 0 });
    if (!deal.ok) throw new Error('deal');
    await addLineItem(owner.id, deal.deal.id, { productId: product.id, quantity: 2 });
    const q = await createQuote(owner.id, deal.deal.id, { title: 'Renewal 2027', recipientName: 'Ana Ruiz' }, owner.id);
    expect(q.ok).toBe(true);
    actAs(owner, owner, 'owner');

    const products = await csv(await exportRoute.GET(get('http://x/api/crm/export?entity=products&format=csv')));
    expect(products).toHaveLength(3);
    const pro = byHeader(products, 1);
    expect(pro).toMatchObject({ Name: 'Pro plan', SKU: 'PRO-1', 'Unit price': '120', Currency: 'USD', 'Billing frequency': 'Monthly', 'Tax %': '21', Status: 'Active' });
    expect(byHeader(products, 2)).toMatchObject({ Name: 'Old plan', Status: 'Archived' });

    const quotes = await csv(await exportRoute.GET(get('http://x/api/crm/export?entity=quotes&format=csv')));
    expect(quotes).toHaveLength(2);
    expect(byHeader(quotes, 1)).toMatchObject({ Title: 'Renewal 2027', Deal: 'Acme renewal', Status: 'Draft', 'Line items': '2 × Pro plan', 'Recipient name': 'Ana Ruiz' });
  });

  it('un member con el permiso solo exporta lo que ve: leads, quotes y registros ajenos no salen, campos ocultos tampoco', async () => {
    const { owner, m1, m2 } = await workspace();
    await setMemberVisibility(owner.id, 'mine');
    await ensureLeadStages(owner.id);
    const hidden = await createContact(owner.id, { firstName: 'Hidden', lastName: 'Person', email: 'hidden@rcx.test', ownerId: m2.id });
    await createLead(owner.id, { name: 'Mine', ownerId: m1.id, contactId: hidden.id });
    await createLead(owner.id, { name: 'Not mine', ownerId: m2.id });

    const p = await createPipeline(owner.id, 'Sales');
    const st = (await createStage(owner.id, p.id, { name: 'Proposal', probability: 50 }))!;
    for (const [name, ownerId] of [['Deal of m1', m1.id], ['Deal of m2', m2.id]] as const) {
      const d = await createDeal(owner.id, { pipelineId: p.id, stageId: st.id, name, amount: 0, ownerId });
      if (!d.ok) throw new Error('deal');
      await addLineItem(owner.id, d.deal.id, { name: 'Setup', quantity: 1, unitPrice: 100 });
      await createQuote(owner.id, d.deal.id, { title: `Quote for ${name}` });
    }

    const obj = await createObject(owner.id, { singular: 'Vehicle', plural: 'Vehicles', primaryLabel: 'Plate' });
    if (!obj.ok) throw new Error('object');
    const secret = await createCustomField(owner.id, { entity: objectEntity(obj.object.id), name: 'cost', label: 'Cost', type: 'text' });
    await createCustomField(owner.id, { entity: objectEntity(obj.object.id), name: 'color', label: 'Color', type: 'text' });
    await setFieldPermissions(owner.id, secret.id, [{ subject: 'role:member', access: 'hidden' }]);
    await createRecord(owner.id, obj.object.id, { name: 'AB123', ownerId: m1.id, custom: { cost: '9000', color: 'red' } });
    await createRecord(owner.id, obj.object.id, { name: 'ZZ999', ownerId: m2.id });

    actAs(owner, m1, 'member', ['crm.export']);
    const leads = await csv(await exportRoute.GET(get('http://x/api/crm/export?entity=leads&format=csv')));
    expect(leads).toHaveLength(2);
    expect(byHeader(leads, 1)).toMatchObject({ 'Lead name': 'Mine', Contact: 'Private record', 'Contact email': '' });
    expect(leads.flat().join(' ')).not.toContain('hidden@rcx.test');

    const quotes = await csv(await exportRoute.GET(get('http://x/api/crm/export?entity=quotes&format=csv')));
    expect(quotes.slice(1).map((r) => byHeader(quotes, quotes.indexOf(r))['Deal'])).toEqual(['Deal of m1']);

    const res = await exportRoute.GET(get(`http://x/api/crm/export?entity=${encodeURIComponent(`obj:${obj.object.id}`)}&format=csv`));
    expect(res.headers.get('content-disposition')).toContain(`crm-${obj.object.slug}-`);
    const records = await csv(res);
    expect(records[0]).toContain('Plate');
    expect(records[0]).toContain('Color');
    expect(records[0]).not.toContain('Cost');
    expect(records).toHaveLength(2);
    expect(byHeader(records, 1)).toMatchObject({ Plate: 'AB123', Color: 'red' });

    // Otro workspace no ve el objeto.
    const stranger = await makeUser('rcx-other');
    actAs(stranger, stranger, 'owner');
    expect((await exportRoute.GET(get(`http://x/api/crm/export?entity=${encodeURIComponent(`obj:${obj.object.id}`)}&format=csv`))).status).toBe(404);
  });

  it('Exportar la vista de leads: filtros, búsqueda y orden del listado, con el total; el board ignora etapa y estado', async () => {
    const { owner, m1, m2 } = await workspace();
    const stages = await ensureLeadStages(owner.id);
    const open = stages.find((s) => s.kind === 'open')!;
    const other = stages.find((s) => s.kind === 'open' && s.id !== open.id) ?? stages.find((s) => s.id !== open.id)!;
    await createLead(owner.id, { name: 'Beta lead', ownerId: m1.id, stageId: open.id });
    await createLead(owner.id, { name: 'Alpha lead', ownerId: m1.id, stageId: open.id });
    await createLead(owner.id, { name: 'Gamma other', ownerId: m2.id, stageId: other.id });
    actAs(owner, owner, 'owner');
    const list = new URLSearchParams({ owner: m1.id, sort: 'name', stage: open.id });
    const res = await exportRoute.GET(get(`http://x/api/crm/export?entity=leads&format=csv&list=${encodeURIComponent(list.toString())}`));
    expect(res.status).toBe(200);
    expect(res.headers.get('x-export-total')).toBe('2');
    expect(res.headers.get('x-export-count')).toBe('2');
    const rows = await csv(res);
    expect(rows.slice(1).map((_, i) => byHeader(rows, i + 1)['Lead name'])).toEqual(['Alpha lead', 'Beta lead']);

    const q = await csv(await exportRoute.GET(get(`http://x/api/crm/export?entity=leads&format=csv&list=${encodeURIComponent('q=gamma')}`)));
    expect(q.slice(1).map((_, i) => byHeader(q, i + 1)['Lead name'])).toEqual(['Gamma other']);

    expect(leadViewFilter(new URLSearchParams({ view: 'board', stage: open.id, status: 'open', sort: 'name' }))).toMatchObject({ stageId: undefined, status: undefined, sort: 'newest' });
    expect(leadViewFilter(new URLSearchParams({ status: 'bogus', sort: 'bogus' }))).toMatchObject({ status: undefined, sort: 'newest' });
    // Con tope: devuelve hasta `cap` y el total de la vista.
    const capped = await listLeadsView(owner.id, {}, 1);
    expect(capped.rows).toHaveLength(1);
    expect(capped.total).toBe(3);
  });

  it('Exportar la vista de un objeto propio: filtro avanzado sobre propiedades visibles, orden, scope y tope', async () => {
    const { owner, m1, m2 } = await workspace();
    const obj = await createObject(owner.id, { singular: 'Vehicle', plural: 'Vehicles', primaryLabel: 'Plate' });
    if (!obj.ok) throw new Error('object');
    const entity = objectEntity(obj.object.id);
    const secret = await createCustomField(owner.id, { entity, name: 'cost', label: 'Cost', type: 'text' });
    await createCustomField(owner.id, { entity, name: 'color', label: 'Color', type: 'text' });
    await setFieldPermissions(owner.id, secret.id, [{ subject: 'role:member', access: 'hidden' }]);
    await createRecord(owner.id, obj.object.id, { name: 'AA111', ownerId: m1.id, custom: { color: 'red', cost: 'high' } });
    await createRecord(owner.id, obj.object.id, { name: 'BB222', ownerId: m1.id, custom: { color: 'blue', cost: 'low' } });
    await createRecord(owner.id, obj.object.id, { name: 'CC333', ownerId: m2.id, custom: { color: 'red', cost: 'low' } });
    const url = (list: string) => `http://x/api/crm/export?entity=${encodeURIComponent(`obj:${obj.object.id}`)}&format=csv&list=${encodeURIComponent(list)}`;
    const names = async (res: Response) => {
      const rows = await csv(res);
      return rows.slice(1).map((_, i) => byHeader(rows, i + 1)['Plate']);
    };

    actAs(owner, owner, 'owner');
    const red = new URLSearchParams({ filters: JSON.stringify([{ f: 'custom:color', o: 'equals', v: 'red' }]), sort: 'name_desc' });
    const res = await exportRoute.GET(get(url(red.toString())));
    expect(res.headers.get('x-export-total')).toBe('2');
    expect(await names(res)).toEqual(['CC333', 'AA111']);

    // Un member con el permiso: solo lo suyo, y un filtro sobre una propiedad oculta no cuenta (no filtra por ella).
    await setMemberVisibility(owner.id, 'mine');
    actAs(owner, m1, 'member', ['crm.export']);
    const byCost = new URLSearchParams({ filters: JSON.stringify([{ f: 'custom:cost', o: 'equals', v: 'high' }]) });
    const mine = await exportRoute.GET(get(url(byCost.toString())));
    expect(mine.headers.get('x-export-total')).toBe('2');
    expect((await names(mine)).sort()).toEqual(['AA111', 'BB222']);

    const capped = await listRecordsView(owner.id, obj.object.id, {}, 2);
    expect(capped.rows).toHaveLength(2);
    expect(capped.total).toBe(3);
  });

  it('`list` solo vale en leads y objetos propios', async () => {
    const { owner } = await workspace();
    actAs(owner, owner, 'owner');
    expect((await exportRoute.GET(get('http://x/api/crm/export?entity=products&format=csv&list=q%3Dx'))).status).toBe(400);
    expect((await exportRoute.GET(get('http://x/api/crm/export?entity=quotes&format=xlsx&list='))).status).toBe(400);
    expect((await exportRoute.GET(get(`http://x/api/crm/export?entity=leads&format=csv&list=${'a'.repeat(4001)}`))).status).toBe(400);
    const full = await exportRoute.GET(get('http://x/api/crm/export?entity=leads&format=csv'));
    expect(full.headers.get('x-export-total')).toBeNull();
  });
});
