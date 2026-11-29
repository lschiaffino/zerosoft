/**
 * CRM C6: las opciones del origen (source) de contactos, deals y leads se
 * editan como las de deal type. Una de fábrica vale siempre (formularios,
 * chats, imports y apps la ponen solas aunque esté archivada para elegir); una
 * propia tiene que estar activa. Acceso a /api/crm/property-options (anónimo,
 * otro workspace, member, owner), formularios, import, leads y su conversión.
 * Datos inventados.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';
import { createContact, createDeal, createPipeline, createStage, updateContact, updateDeal } from '@/lib/crm';
import { buildRecordContext } from '@/lib/crm-ai';
import { CrmRefError } from '@/lib/crm-refs';
import { getDb } from '@/lib/db';
import { createForm, submitForm } from '@/lib/crm-forms';
import type { FormField } from '@/lib/crm-forms-schema';
import { importContacts } from '@/lib/crm-import';
import { convertLead, createLead } from '@/lib/crm-leads';
import { addOption, listOptionSets, optionUsage, resolveOptionInput, updateOption } from '@/lib/crm-property-options';
import { buildDealCloneBody } from '@/lib/crm-deal-clone';
import type { SessionUser } from '@/lib/session';
import { asMember, asOwner, workspaceWithMember } from './access-helpers';

const session = vi.hoisted(() => ({ user: null as SessionUser | null }));
vi.mock('@/lib/session', async (orig) => ({ ...((await orig()) as object), getCurrentUser: async () => session.user }));
vi.mock('next/cache', () => ({ revalidatePath: () => undefined }));

const route = await import('@/app/api/crm/property-options/route');

beforeEach(() => {
  session.user = null;
});

const uid = () => Math.random().toString(36).slice(2, 8);
const post = (body: unknown) =>
  new NextRequest('http://x/api/crm/property-options', { method: 'POST', body: JSON.stringify(body), headers: { 'content-type': 'application/json' } });

async function pipelineOf(ws: string) {
  const p = await createPipeline(ws, `P ${uid()}`);
  const stage = (await createStage(ws, p.id, { name: 'Intro', probability: 10 }))!;
  return { pipelineId: p.id, stageId: stage.id };
}

describe('origen: opciones del workspace', () => {
  it('por defecto las de fábrica; una propia se agrega por la ruta; acceso y aislamiento', async () => {
    const w = await workspaceWithMember('c6-src');
    expect((await listOptionSets(w.owner.id)).source.map((o) => o.value)).toContain('referral');
    expect((await route.POST(post({ action: 'add', property: 'source', label: 'Partner' }))).status).toBe(401);
    session.user = asOwner(w.owner);
    expect((await route.POST(post({ action: 'add', property: 'source', label: 'Partner' }))).status).toBe(200);
    session.user = asMember(w.owner, w.member);
    const sets = (await (await route.GET()).json()) as { source: Array<{ label: string | null }> };
    expect(sets.source.some((o) => o.label === 'Partner')).toBe(true);
    expect((await route.POST(post({ action: 'add', property: 'source', label: 'Webinar' }))).status).toBe(403);
    session.user = asOwner(w.stranger);
    const theirs = (await (await route.GET()).json()) as { source: Array<{ label: string | null }> };
    expect(theirs.source.some((o) => o.label === 'Partner')).toBe(false);
  });

  it('contactos y deals: una propia activa sí, archivada o ajena no; una de fábrica archivada sigue valiendo', async () => {
    const w = await workspaceWithMember('c6-src-write');
    const ws = w.owner.id;
    const partner = await addOption(ws, 'source', 'Partner');
    const theirs = await addOption(w.stranger.id, 'source', 'Their source');
    const contact = await createContact(ws, { firstName: 'Noa', email: `noa-${uid()}@example.test`, source: partner.value });
    expect(contact.source).toBe(partner.value);
    await expect(updateContact(ws, contact.id, { source: theirs.value })).rejects.toBeInstanceOf(CrmRefError);

    await updateOption(ws, 'source', partner.value, { archived: true });
    await updateOption(ws, 'source', 'ads', { archived: true });
    // La que ya tenía se conserva; otro registro no la toma.
    expect(await updateContact(ws, contact.id, { source: partner.value, jobTitle: 'Buyer' })).not.toBeNull();
    await expect(createContact(ws, { firstName: 'Other', email: `o-${uid()}@example.test`, source: partner.value })).rejects.toBeInstanceOf(CrmRefError);
    // Una de fábrica archivada: la ponen formularios, chats e imports solos, sigue valiendo.
    expect((await createContact(ws, { firstName: 'Ads', email: `a-${uid()}@example.test`, source: 'ads' })).source).toBe('ads');

    const { pipelineId, stageId } = await pipelineOf(ws);
    const res = await createDeal(ws, { pipelineId, stageId, name: `Deal ${uid()}`, source: 'ads' });
    if (!res.ok) throw new Error(res.reason);
    await expect(updateDeal(ws, res.deal.id, { source: partner.value })).rejects.toBeInstanceOf(CrmRefError);
    await expect(createDeal(ws, { pipelineId, stageId, name: `Deal ${uid()}`, source: theirs.value })).rejects.toBeInstanceOf(CrmRefError);

    const usage = await optionUsage(ws, 'source');
    expect(usage[partner.value]).toBe(1);
    expect(usage.ads).toBe(2);
  });

  it('leads: origen propio; al convertir, viaja si sigue valiendo y se cae si se archivó', async () => {
    const w = await workspaceWithMember('c6-src-lead');
    const ws = w.owner.id;
    await pipelineOf(ws);
    const partner = await addOption(ws, 'source', 'Partner');
    const keep = await createLead(ws, { name: `Lead keep ${uid()}`, source: partner.value });
    const drop = await createLead(ws, { name: `Lead drop ${uid()}`, source: partner.value });
    const conv = await convertLead(ws, keep.id);
    expect(conv.ok).toBe(true);
    const dealKeep = (await getDb().prepare('SELECT source FROM crm_deals WHERE id = ?').get(conv.ok ? conv.dealId : '')) as { source: string };
    expect(dealKeep.source).toBe(partner.value);

    await updateOption(ws, 'source', partner.value, { archived: true });
    await expect(createLead(ws, { name: `Lead new ${uid()}`, source: partner.value })).rejects.toBeInstanceOf(CrmRefError);
    const conv2 = await convertLead(ws, drop.id);
    expect(conv2.ok).toBe(true);
    const dealDrop = (await getDb().prepare('SELECT source FROM crm_deals WHERE id = ?').get(conv2.ok ? conv2.dealId : '')) as { source: string };
    expect(dealDrop.source).toBe('');
  });

  it('formulario con un origen propio que después se archivó: el envío entra igual con "form"', async () => {
    const w = await workspaceWithMember('c6-src-form');
    const ws = w.owner.id;
    const partner = await addOption(ws, 'source', 'Partner');
    const fields: FormField[] = [{ id: 'email', type: 'email', label: 'Email', property: 'email', required: true }];
    const form = await createForm(ws, { name: 'Alta', fields, settings: { minSubmitSeconds: 0, updateExisting: false, source: partner.value } });
    expect(await submitForm(form.token, { values: { email: `p1-${uid()}@form.test` }, elapsedMs: 9000 })).toMatchObject({ ok: true, created: true });
    await updateOption(ws, 'source', partner.value, { archived: true });
    expect(await submitForm(form.token, { values: { email: `p2-${uid()}@form.test` }, elapsedMs: 9000 })).toMatchObject({ ok: true, created: true });
    const rows = (await getDb().prepare("SELECT email, source FROM crm_contacts WHERE user_id = ? AND email LIKE 'p_-%@form.test'").all(ws)) as Array<{ email: string; source: string }>;
    expect(rows.find((r) => r.email.startsWith('p1-'))?.source).toBe(partner.value);
    expect(rows.find((r) => r.email.startsWith('p2-'))?.source).toBe('form');
  });

  it('automatizaciones, flujos y robots: por clave o nombre; un origen que no existe va como "other" y nunca falla', async () => {
    const w = await workspaceWithMember('c6-src-auto');
    const ws = w.owner.id;
    const partner = await addOption(ws, 'source', 'Partner');
    expect(await resolveOptionInput(ws, 'source', 'partner')).toBe(partner.value);
    expect(await resolveOptionInput(ws, 'source', 'Referral')).toBe('referral');
    expect(await resolveOptionInput(ws, 'source', 'flow')).toBe('other');
    expect(await resolveOptionInput(ws, 'source', 'robot:Importer')).toBe('other');
    expect(await resolveOptionInput(ws, 'lifecycleStage', 'Customer')).toBe('customer');
    expect(await resolveOptionInput(ws, 'lifecycleStage', 'nope')).toBe('nope');
    expect(await resolveOptionInput(ws, 'jobTitle', 'CTO')).toBe('CTO');
    await updateOption(ws, 'source', partner.value, { archived: true });
    expect(await resolveOptionInput(ws, 'source', 'Partner')).toBe('other');
    // Un contacto creado con el resultado se guarda sin error.
    const c = await createContact(ws, { firstName: 'Auto', email: `auto-${uid()}@example.test`, source: await resolveOptionInput(ws, 'source', 'webhook') });
    expect(c.source).toBe('other');

    // Clonar un deal con un origen propio archivado: no viaja; sin origen, tampoco (la API no acepta uno vacío).
    const stages = [{ id: 's', is_won: 0, is_lost: 0 }];
    const base = { pipeline_id: 'p', stage_id: 's', name: 'X', amount: 1, currency: 'USD', close_date: null, owner_id: null, description: '', custom: '{}', priority: 'medium', source: partner.value };
    const links = { contactIds: [], companyId: null, companyIds: [] };
    expect(buildDealCloneBody(base, stages, links, '(copy)', undefined, undefined, ['organic', 'other'])).not.toHaveProperty('source');
    expect(buildDealCloneBody({ ...base, source: 'organic' }, stages, links, '(copy)', undefined, undefined, ['organic', 'other'])).toMatchObject({ source: 'organic' });
    expect(buildDealCloneBody({ ...base, source: '' }, stages, links, '(copy)')).not.toHaveProperty('source');
  });

  it('import por nombre o por el mapeo de otros CRMs; la ficha que lee la IA nombra el origen', async () => {
    const w = await workspaceWithMember('c6-src-import');
    const ws = w.owner.id;
    const partner = await addOption(ws, 'source', 'Partner referral');
    const res = await importContacts(
      ws,
      [
        { email: `i1-${uid()}@example.test`, firstName: 'I1', source: 'partner referral' },
        { email: `i2-${uid()}@example.test`, firstName: 'I2', source: 'Organic search' },
        { email: `i3-${uid()}@example.test`, firstName: 'I3', source: 'carrier pigeon' },
      ],
      'skip',
    );
    expect(res.created).toBe(3);
    expect(res.errors.some((e) => e.includes('source') && e.includes('carrier pigeon'))).toBe(true);
    const rows = (await getDb().prepare("SELECT first_name, source, id FROM crm_contacts WHERE user_id = ? AND first_name IN ('I1','I2','I3')").all(ws)) as Array<{ first_name: string; source: string; id: string }>;
    const by = Object.fromEntries(rows.map((r) => [r.first_name, r]));
    expect(by.I1.source).toBe(partner.value);
    expect(by.I2.source).toBe('organic');
    expect(by.I3.source).toBe('');
    const ctx = await buildRecordContext(ws, 'contact', by.I1.id, null);
    expect(ctx!.lines.find((l) => l.startsWith('Properties:'))).toContain('source Partner referral');
  });
});
