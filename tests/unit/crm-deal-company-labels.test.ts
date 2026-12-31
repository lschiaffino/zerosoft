/**
 * CRM: labels de asociación deal ↔ empresa (HubSpot: "Revendedor", "Cliente
 * final"). Se guardan, se listan en las dos puntas, se validan contra el par
 * y el workspace, se limpian al borrar el label y respetan la visibilidad.
 * Los datos son inventados.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';
import { createCompany, createDeal, createPipeline, createStage, getCompany, getDeal } from '@/lib/crm';
import { setMemberVisibility } from '@/lib/crm-visibility';
import { associate, listAssociations } from '@/lib/crm-assoc';
import {
  MAX_LABELS_PER_ASSOC,
  assocLabelOptions,
  assocLabelsOf,
  createAssociationLabel,
  customLabelValue,
  deleteAssociationLabel,
  encodeAssocLabels,
} from '@/lib/crm-assoc-labels';
import { createApiKey } from '@/lib/api-auth';
import { getDb } from '@/lib/db';
import type { SessionUser } from '@/lib/session';
import { asMember, asOwner, workspaceWithMember } from './access-helpers';
import { makeUser } from './helpers';

const session = vi.hoisted(() => ({ user: null as SessionUser | null }));
vi.mock('@/lib/session', async (orig) => ({
  ...((await orig()) as object),
  getCurrentUser: async () => session.user,
}));
vi.mock('next/cache', () => ({ revalidatePath: () => undefined }));

const labelsRoute = await import('@/app/api/crm/association-labels/route');
const assocRoute = await import('@/app/api/crm/associations/route');
const v1Assoc = await import('@/app/api/v1/crm/associations/route');
const actions = await import('@/components/crm/associationActions');

beforeEach(() => {
  session.user = null;
});

const json = (url: string, method: string, body: unknown, key?: string) =>
  new NextRequest(url, {
    method,
    headers: { 'content-type': 'application/json', ...(key ? { authorization: `Bearer ${key}` } : {}) },
    body: JSON.stringify(body),
  });

async function rejection(p: Promise<unknown>): Promise<unknown> {
  return p.then(
    () => null,
    (e: unknown) => e,
  );
}

async function deal(ws: string, name: string, extra: Partial<Parameters<typeof createDeal>[1]> = {}) {
  const p = await createPipeline(ws, 'Ventas');
  const s = await createStage(ws, p.id, { name: 'Abierto' });
  const res = await createDeal(ws, { name, pipelineId: p.id, stageId: s!.id, ...extra });
  if (!res.ok) throw new Error('deal');
  return res.deal;
}

const labelRow = (dealId: string, companyId: string) =>
  getDb().prepare('SELECT label FROM crm_deal_companies WHERE deal_id = ? AND company_id = ?').get(dealId, companyId) as Promise<
    { label: string } | undefined
  >;

describe('labels deal ↔ empresa', () => {
  it('se guardan, se listan en las dos puntas y en las fichas, y cambiar el label no toca la primaria', async () => {
    const ws = (await makeUser('dcl-basic')).id;
    const reseller = await createAssociationLabel(ws, 'deal_company', 'Revendedor');
    const value = customLabelValue(reseller.id);
    const acme = await createCompany(ws, { name: 'Acme' });
    const partner = await createCompany(ws, { name: 'Partner' });
    const d = await deal(ws, 'Renovación', { companyId: acme.id });

    await associate(ws, { fromType: 'deal', fromId: d.id, toType: 'company', toId: partner.id, label: value });
    const fromDeal = await listAssociations(ws, 'deal', d.id);
    expect(fromDeal?.companies).toEqual([
      expect.objectContaining({ id: acme.id, is_primary: true, label: '' }),
      expect.objectContaining({ id: partner.id, is_primary: false, label: value }),
    ]);
    // Desde la empresa (company → deal también vale).
    expect((await listAssociations(ws, 'company', partner.id))?.deals?.[0]).toMatchObject({ id: d.id, label: value });
    await associate(ws, { fromType: 'company', fromId: acme.id, toType: 'deal', toId: d.id, label: value });
    expect((await labelRow(d.id, acme.id))?.label).toBe(value);
    expect((await getDeal(ws, d.id))?.companies.map((c) => [c.id, c.is_primary, c.assoc_label])).toEqual([
      [acme.id, 1, value],
      [partner.id, 0, value],
    ]);
    expect((await getCompany(ws, partner.id))?.deals[0].assoc_label).toBe(value);
    // Sin label vuelve a '' y la primaria sigue siendo la misma.
    await associate(ws, { fromType: 'deal', fromId: d.id, toType: 'company', toId: acme.id, label: '' });
    expect((await labelRow(d.id, acme.id))?.label).toBe('');
    expect((await getDeal(ws, d.id))?.companies[0]).toMatchObject({ id: acme.id, is_primary: 1 });

    expect(assocLabelOptions('deal_company', [reseller], (k) => k)).toEqual([{ value, label: 'Revendedor' }]);
  });

  it('no acepta labels de fábrica, de otro par ni de otro workspace', async () => {
    const ws = (await makeUser('dcl-cross')).id;
    const other = (await makeUser('dcl-cross-other')).id;
    const foreign = await createAssociationLabel(other, 'deal_company', 'Ajeno');
    const contactLabel = await createAssociationLabel(ws, 'deal_contact', 'Decisor');
    const co = await createCompany(ws, { name: 'Acme' });
    const d = await deal(ws, 'Uno');
    for (const label of ['billing', customLabelValue(foreign.id), customLabelValue(contactLabel.id), 'custom:nope']) {
      expect(await rejection(associate(ws, { fromType: 'deal', fromId: d.id, toType: 'company', toId: co.id, label }))).toMatchObject({
        code: 'invalid_label',
      });
    }
    // Un label rechazado no deja la asociación creada.
    expect(await labelRow(d.id, co.id)).toBeUndefined();
  });

  it('al borrar el label, las asociaciones que lo usaban quedan sin label (solo en este workspace)', async () => {
    const ws = (await makeUser('dcl-delete')).id;
    const label = await createAssociationLabel(ws, 'deal_company', 'Revendedor');
    const co = await createCompany(ws, { name: 'Acme' });
    const d = await deal(ws, 'Uno');
    await associate(ws, { fromType: 'deal', fromId: d.id, toType: 'company', toId: co.id, label: customLabelValue(label.id) });
    expect(await deleteAssociationLabel(ws, label.id)).toBe(true);
    expect((await labelRow(d.id, co.id))?.label).toBe('');
    expect((await listAssociations(ws, 'deal', d.id))?.companies).toHaveLength(1);
  });

  it('una asociación lleva varias etiquetas; borrar una deja las otras', async () => {
    const ws = (await makeUser('dcl-multi')).id;
    const reseller = customLabelValue((await createAssociationLabel(ws, 'deal_company', 'Revendedor')).id);
    const payer = customLabelValue((await createAssociationLabel(ws, 'deal_company', 'Pagador')).id);
    const payerId = payer.slice('custom:'.length);
    const co = await createCompany(ws, { name: 'Acme' });
    const d = await deal(ws, 'Uno');
    await associate(ws, { fromType: 'deal', fromId: d.id, toType: 'company', toId: co.id, labels: [reseller, payer, reseller] });
    expect((await labelRow(d.id, co.id))?.label).toBe(reseller);
    expect((await listAssociations(ws, 'deal', d.id))?.companies?.[0]).toMatchObject({ label: reseller, labels: [reseller, payer] });
    expect((await listAssociations(ws, 'company', co.id))?.deals?.[0]).toMatchObject({ labels: [reseller, payer] });
    // Cambiar solo `label` (la API de antes) deja una sola etiqueta.
    await associate(ws, { fromType: 'deal', fromId: d.id, toType: 'company', toId: co.id, label: payer });
    expect((await listAssociations(ws, 'deal', d.id))?.companies?.[0]).toMatchObject({ labels: [payer] });
    // Una etiqueta inválida en la lista rechaza todo y no cambia nada.
    expect(
      await rejection(associate(ws, { fromType: 'deal', fromId: d.id, toType: 'company', toId: co.id, labels: [reseller, 'custom:nope'] })),
    ).toMatchObject({ code: 'invalid_label' });
    const tooMany = Array.from({ length: MAX_LABELS_PER_ASSOC + 1 }, (_, i) => `custom:x${i}`);
    expect(
      await rejection(associate(ws, { fromType: 'deal', fromId: d.id, toType: 'company', toId: co.id, labels: tooMany })),
    ).toMatchObject({ code: 'too_many_labels' });
    await associate(ws, { fromType: 'deal', fromId: d.id, toType: 'company', toId: co.id, labels: [reseller, payer] });
    expect(await deleteAssociationLabel(ws, payerId)).toBe(true);
    expect((await listAssociations(ws, 'deal', d.id))?.companies?.[0]).toMatchObject({ label: reseller, labels: [reseller] });
    await associate(ws, { fromType: 'deal', fromId: d.id, toType: 'company', toId: co.id, labels: [] });
    expect(await labelRow(d.id, co.id)).toEqual({ label: '' });
  });

  it('assocLabelsOf lee las dos columnas y tolera filas de antes', () => {
    expect(assocLabelsOf('', '')).toEqual([]);
    expect(assocLabelsOf('billing', '')).toEqual(['billing']);
    expect(assocLabelsOf('billing', JSON.stringify(['billing', 'custom:a']))).toEqual(['billing', 'custom:a']);
    // Si `label` cambió sin la lista, manda `label`.
    expect(assocLabelsOf('custom:b', JSON.stringify(['billing', 'custom:a']))).toEqual(['custom:b']);
    expect(assocLabelsOf('billing', '{roto')).toEqual(['billing']);
    expect(encodeAssocLabels(['a', 'b'])).toEqual({ label: 'a', labels: '["a","b"]' });
    expect(encodeAssocLabels([])).toEqual({ label: '', labels: '' });
  });

  it('crear el label es de owner y admin; el par nuevo se acepta en la ruta', async () => {
    const w = await workspaceWithMember('dcl-route');
    session.user = asMember(w.owner, w.member);
    expect((await labelsRoute.POST(json('http://x', 'POST', { pair: 'deal_company', name: 'Revendedor' }))).status).toBe(403);
    session.user = asOwner(w.owner);
    const res = await labelsRoute.POST(json('http://x', 'POST', { pair: 'deal_company', name: 'Revendedor' }));
    expect(res.status).toBe(201);
    expect(await res.json()).toMatchObject({ pair: 'deal_company', name: 'Revendedor' });
  });

  it('respeta la visibilidad por owner (ficha, API de sesión y API v1) y cambiar el label no crea la asociación', async () => {
    const w = await workspaceWithMember('dcl-scope');
    await setMemberVisibility(w.owner.id, 'mine');
    const label = await createAssociationLabel(w.owner.id, 'deal_company', 'Revendedor');
    const value = customLabelValue(label.id);
    const theirs = await createCompany(w.owner.id, { name: 'Ajena', ownerId: w.friend.id });
    const mine = await createCompany(w.owner.id, { name: 'Mía', ownerId: w.member.id });
    const hiddenDeal = await deal(w.owner.id, 'Oculto', { ownerId: w.friend.id, companyId: mine.id });
    const myDeal = await deal(w.owner.id, 'Mío', { ownerId: w.member.id, companyId: mine.id });
    await associate(w.owner.id, { fromType: 'deal', fromId: myDeal.id, toType: 'company', toId: theirs.id });

    session.user = asMember(w.owner, w.member);
    expect(await rejection(actions.setDealCompanyLabel(hiddenDeal.id, mine.id, [value]))).toBeInstanceOf(Error);
    expect(await rejection(actions.setCompanyDealLabel(theirs.id, myDeal.id, [value]))).toBeInstanceOf(Error);
    const other = await createCompany(w.owner.id, { name: 'Otra mía', ownerId: w.member.id });
    expect(await rejection(actions.setDealCompanyLabel(myDeal.id, other.id, [value]))).toBeInstanceOf(Error);
    expect(await labelRow(myDeal.id, other.id)).toBeUndefined();
    const viaRoute = await assocRoute.POST(
      json('http://x/api/crm/associations', 'POST', { fromType: 'deal', fromId: hiddenDeal.id, toType: 'company', toId: mine.id, label: value }),
    );
    expect(viaRoute.status).toBe(404);
    const key = (await createApiKey(w.owner.id, 'member', w.member.id)).key;
    const viaV1 = await v1Assoc.POST(
      json('http://x/api/v1/crm/associations', 'POST', { fromType: 'company', fromId: mine.id, toType: 'deal', toId: hiddenDeal.id, label: value }, key),
    );
    expect(viaV1.status).toBe(404);
    expect((await labelRow(hiddenDeal.id, mine.id))?.label).toBe('');

    await actions.setCompanyDealLabel(mine.id, myDeal.id, [value]);
    expect((await labelRow(myDeal.id, mine.id))?.label).toBe(value);
    const ok = await v1Assoc.POST(
      json('http://x/api/v1/crm/associations', 'POST', { fromType: 'deal', fromId: myDeal.id, toType: 'company', toId: mine.id, label: '' }, key),
    );
    expect(ok.status).toBeLessThan(300);
    expect((await labelRow(myDeal.id, mine.id))?.label).toBe('');
  });
});
