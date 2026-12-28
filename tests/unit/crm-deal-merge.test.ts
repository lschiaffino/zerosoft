import { beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';
import {
  createActivity,
  createCompany,
  createContact,
  createDeal,
  createPipeline,
  createStage,
  getDeal,
} from '@/lib/crm';
import { getDb, type CrmDealRow } from '@/lib/db';
import { associateDealCompany } from '@/lib/crm-assoc';
import { addLineItem } from '@/lib/crm-products';
import { dealMergeFillPatch, mergeDeals } from '@/lib/crm-deal-merge';
import { listTrash, restoreTrash } from '@/lib/crm-trash';
import { makeUser } from './helpers';

const session = vi.hoisted(() => ({ user: null as null | Record<string, unknown> }));
vi.mock('@/lib/session', () => ({
  getCurrentUser: async () => session.user,
  realUserId: (u: { id: string; actingUser?: { id: string } }) => u.actingUser?.id ?? u.id,
  isWorkspaceAdmin: (u: { role: string }) => u.role === 'owner' || u.role === 'admin',
}));
const mergeRoute = await import('@/app/api/crm/deals/merge/route');

beforeEach(() => {
  session.user = null;
});

const post = (body: unknown) =>
  new NextRequest('http://x/api/crm/deals/merge', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  }) as never;

async function setup(tag: string) {
  const u = await makeUser(tag);
  const p = await createPipeline(u.id, 'Sales');
  const stage = await createStage(u.id, p.id, { name: 'New' });
  return { u, pipelineId: p.id, stageId: stage!.id };
}

describe('CRM: fusionar deals', () => {
  it('completa lo vacío con el descartado (puro)', () => {
    const base = { description: '', source: '', deal_type: '', next_step: '', amount: 0, amount_override: 0, close_date: null, owner_id: null, currency: 'USD', custom: '{}' };
    const keep = { ...base, description: 'mine', custom: '{"a":"x","b":""}' } as unknown as CrmDealRow;
    const drop = { ...base, description: 'theirs', source: 'referral', amount: 500, currency: 'EUR', owner_id: 'o1', custom: '{"a":"y","b":"z"}' } as unknown as CrmDealRow;
    const patch = Object.fromEntries(dealMergeFillPatch(keep, drop));
    expect(patch).toMatchObject({ source: 'referral', amount: 500, currency: 'EUR', owner_id: 'o1' });
    expect(patch.description).toBeUndefined();
    expect(JSON.parse(patch.custom as string)).toEqual({ a: 'x', b: 'z' });
  });

  it('mueve contactos, empresas, actividades y líneas, y manda el descartado a la papelera', async () => {
    const { u, pipelineId, stageId } = await setup('dealmerge1');
    const keep = await createDeal(u.id, { name: 'Acme', pipelineId, stageId });
    const drop = await createDeal(u.id, { name: 'Acme (copy)', pipelineId, stageId, description: 'from drop' });
    if (!keep.ok || !drop.ok) throw new Error('deal');
    const co = await createCompany(u.id, { name: 'Acme Inc' });
    const other = await createCompany(u.id, { name: 'Other' });
    const ann = await createContact(u.id, { firstName: 'Ann', email: 'ann@acme.io' });
    await associateDealCompany(u.id, keep.deal.id, co.id);
    await associateDealCompany(u.id, drop.deal.id, co.id);
    await associateDealCompany(u.id, drop.deal.id, other.id);
    const db = getDb();
    await db.prepare('INSERT INTO crm_deal_contacts (deal_id, contact_id) VALUES (?, ?)').run(drop.deal.id, ann.id);
    const note = await createActivity(u.id, { type: 'note', subject: 'Call', dealId: drop.deal.id });
    await addLineItem(u.id, drop.deal.id, { name: 'Seat', quantity: 2, unitPrice: 100 });

    const res = await mergeDeals(u.id, keep.deal.id, drop.deal.id, 'a@b.c');
    if (!res.ok) throw new Error('merge');
    expect(res.deal.description).toBe('from drop');
    expect(res.deal.amount).toBe(200);

    expect(await db.prepare('SELECT 1 FROM crm_deals WHERE id = ?').get(drop.deal.id)).toBeUndefined();
    const merged = await getDeal(u.id, keep.deal.id);
    expect(merged?.companies?.map((c) => c.id).sort()).toEqual([co.id, other.id].sort());
    expect(merged?.contacts?.map((c) => c.id)).toEqual([ann.id]);
    expect(((await db.prepare('SELECT deal_id FROM crm_activities WHERE id = ?').get(note.id)) as { deal_id: string }).deal_id).toBe(keep.deal.id);
    const primaries = (await db
      .prepare('SELECT COUNT(*) AS n FROM crm_deal_companies WHERE deal_id = ? AND is_primary = 1')
      .get(keep.deal.id)) as { n: number };
    expect(primaries.n).toBe(1);

    const bin = await listTrash(u.id);
    expect(bin).toHaveLength(1);
    expect(bin[0]).toMatchObject({ entity: 'deal', record_id: drop.deal.id, merged_into: keep.deal.id, merged_into_name: 'Acme' });
    expect(await restoreTrash(u.id, bin[0].id)).toEqual({ ok: true, entity: 'deal', recordId: drop.deal.id });
    expect(await db.prepare('SELECT 1 FROM crm_deals WHERE id = ?').get(drop.deal.id)).toBeTruthy();
  });

  it('no fusiona un deal consigo mismo ni uno de otro workspace', async () => {
    const { u, pipelineId, stageId } = await setup('dealmerge2');
    const b = await setup('dealmerge3');
    const a1 = await createDeal(u.id, { name: 'A', pipelineId, stageId });
    const b1 = await createDeal(b.u.id, { name: 'B', pipelineId: b.pipelineId, stageId: b.stageId });
    if (!a1.ok || !b1.ok) throw new Error('deal');
    expect(await mergeDeals(u.id, a1.deal.id, a1.deal.id)).toEqual({ ok: false, reason: 'same' });
    expect(await mergeDeals(u.id, a1.deal.id, b1.deal.id)).toEqual({ ok: false, reason: 'not_found' });
  });

  it('la ruta pide sesión, valida el cuerpo y no ve deals ajenos', async () => {
    const { u, pipelineId, stageId } = await setup('dealmerge4');
    const b = await setup('dealmerge5');
    const a1 = await createDeal(u.id, { name: 'A', pipelineId, stageId });
    const a2 = await createDeal(u.id, { name: 'A2', pipelineId, stageId });
    const b1 = await createDeal(b.u.id, { name: 'B', pipelineId: b.pipelineId, stageId: b.stageId });
    if (!a1.ok || !a2.ok || !b1.ok) throw new Error('deal');
    expect((await mergeRoute.POST(post({ keepId: a1.deal.id, dropId: a2.deal.id }))).status).toBe(401);
    session.user = { ...u, role: 'owner', team: null };
    expect((await mergeRoute.POST(post({}))).status).toBe(400);
    expect((await mergeRoute.POST(post({ keepId: a1.deal.id, dropId: a1.deal.id }))).status).toBe(400);
    expect((await mergeRoute.POST(post({ keepId: a1.deal.id, dropId: b1.deal.id }))).status).toBe(404);
    const ok = await mergeRoute.POST(post({ keepId: a1.deal.id, dropId: a2.deal.id }));
    expect(ok.status).toBe(200);
    expect(((await ok.json()) as { id: string }).id).toBe(a1.deal.id);
  });
});
