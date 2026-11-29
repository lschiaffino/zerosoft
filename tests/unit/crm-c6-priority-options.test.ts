/**
 * CRM C6: las opciones de la prioridad del deal se editan como las de deal
 * type (agregar, renombrar, ordenar, archivar). Acceso a
 * /api/crm/property-options (anónimo, otro workspace, member, owner), la
 * escritura de un deal (una archivada o ajena no se guarda, el alta sin
 * prioridad toma la de siempre si sigue activa), import, clonado, el uso por
 * opción y el asistente de IA. La prioridad de las tareas no cambia. Datos
 * inventados.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';
import { setAiModelOverride } from '@/lib/ai';
import { createDeal, createPipeline, createStage, getDeal, updateDeal } from '@/lib/crm';
import { buildRecordContext } from '@/lib/crm-ai';
import { runAssistant } from '@/lib/crm-ai-assistant';
import { buildDealCloneBody } from '@/lib/crm-deal-clone';
import { CrmRefError } from '@/lib/crm-refs';
import { getDb } from '@/lib/db';
import { importDeals } from '@/lib/crm-import';
import { addOption, listOptionSets, optionUsage, updateOption } from '@/lib/crm-property-options';
import { optionPropertyOf } from '@/lib/crm-property-options-shared';
import type { SessionUser } from '@/lib/session';
import { asMember, asOwner, workspaceWithMember } from './access-helpers';
import { scriptedModel } from './ai-mock';

const session = vi.hoisted(() => ({ user: null as SessionUser | null }));
vi.mock('@/lib/session', async (orig) => ({ ...((await orig()) as object), getCurrentUser: async () => session.user }));
vi.mock('next/cache', () => ({ revalidatePath: () => undefined }));

const route = await import('@/app/api/crm/property-options/route');
const importRoute = await import('@/app/api/crm/import/route');
const dealRoute = await import('@/lib/routes/crm/deals/[id]/route');

const ENV_KEYS = ['AI_GATEWAY_API_KEY', 'VERCEL_OIDC_TOKEN', 'VERCEL', 'AI_ENABLED', 'AI_FREE_TOKENS_PER_MONTH', 'CRM_AI_FAKE', 'RATE_LIMIT_DISABLED'];
const saved: Record<string, string | undefined> = {};

beforeEach(() => {
  session.user = null;
  for (const k of ENV_KEYS) {
    saved[k] = process.env[k];
    delete process.env[k];
  }
  process.env.RATE_LIMIT_DISABLED = 'true';
});

afterEach(() => {
  setAiModelOverride(null);
  for (const k of ENV_KEYS) {
    if (saved[k] === undefined) delete process.env[k];
    else process.env[k] = saved[k];
  }
});

const uid = () => Math.random().toString(36).slice(2, 8);
const post = (body: unknown) =>
  new NextRequest('http://x/api/crm/property-options', { method: 'POST', body: JSON.stringify(body), headers: { 'content-type': 'application/json' } });
const patchDeal = (id: string, body: unknown) =>
  dealRoute.PATCH(new NextRequest(`http://x/api/crm/deals/${id}`, { method: 'PATCH', body: JSON.stringify(body), headers: { 'content-type': 'application/json' } }), {
    params: Promise.resolve({ id }),
  });

async function pipelineOf(ws: string) {
  const p = await createPipeline(ws, `P ${uid()}`);
  const stage = (await createStage(ws, p.id, { name: 'Intro', probability: 10 }))!;
  return { pipelineId: p.id, stageId: stage.id };
}

async function dealIn(ws: string, priority?: string) {
  const { pipelineId, stageId } = await pipelineOf(ws);
  const res = await createDeal(ws, { pipelineId, stageId, name: `Deal ${uid()}`, amount: 100, ...(priority !== undefined ? { priority } : {}) });
  if (!res.ok) throw new Error(res.reason);
  return res.deal;
}

describe('prioridad del deal: opciones del workspace', () => {
  it('por defecto low, medium y high; una propia se agrega y se renombra por la ruta', async () => {
    const w = await workspaceWithMember('c6-prio');
    expect((await listOptionSets(w.owner.id)).priority.map((o) => o.value)).toEqual(['low', 'medium', 'high']);
    expect(optionPropertyOf('priority')).toBe('priority');
    session.user = asOwner(w.owner);
    const res = await route.POST(post({ action: 'add', property: 'priority', label: 'Urgent' }));
    expect(res.status).toBe(200);
    const urgent = ((await res.json()) as { options: Array<{ value: string; label: string | null }> }).options.find((o) => o.label === 'Urgent')!;
    expect(urgent.value).toMatch(/^opt_/);
    expect((await route.POST(post({ action: 'update', property: 'priority', value: 'high', label: 'Hot' }))).status).toBe(200);
    expect((await listOptionSets(w.owner.id)).priority.find((o) => o.value === 'high')?.label).toBe('Hot');
  });

  it('acceso: anónimo 401, member lee y no edita, otro workspace no ve las propias', async () => {
    const w = await workspaceWithMember('c6-prio-acc');
    await addOption(w.owner.id, 'priority', 'Blocker');
    expect((await route.POST(post({ action: 'add', property: 'priority', label: 'X' }))).status).toBe(401);
    session.user = asMember(w.owner, w.member);
    const sets = (await (await route.GET()).json()) as { priority: Array<{ label: string | null }> };
    expect(sets.priority.some((o) => o.label === 'Blocker')).toBe(true);
    expect((await route.POST(post({ action: 'add', property: 'priority', label: 'Y' }))).status).toBe(403);
    session.user = asOwner(w.stranger);
    const theirs = (await (await route.GET()).json()) as { priority: Array<{ label: string | null }> };
    expect(theirs.priority.some((o) => o.label === 'Blocker')).toBe(false);
  });

  it('escritura: activa sí, archivada o ajena no, la que ya tenía se conserva; el alta toma medium o la primera activa', async () => {
    const w = await workspaceWithMember('c6-prio-write');
    const ws = w.owner.id;
    const urgent = await addOption(ws, 'priority', 'Urgent');
    const theirs = await addOption(w.stranger.id, 'priority', 'Their prio');

    expect((await dealIn(ws)).priority).toBe('medium');
    const deal = await dealIn(ws, urgent.value);
    expect((await getDeal(ws, deal.id))?.deal.priority).toBe(urgent.value);
    await expect(updateDeal(ws, deal.id, { priority: theirs.value })).rejects.toBeInstanceOf(CrmRefError);

    await updateOption(ws, 'priority', urgent.value, { archived: true });
    expect(await updateDeal(ws, deal.id, { priority: urgent.value, name: 'Renamed' })).not.toBeNull();
    const other = await dealIn(ws);
    await expect(updateDeal(ws, other.id, { priority: urgent.value })).rejects.toBeInstanceOf(CrmRefError);

    // Sin medium activa, un alta sin prioridad toma la primera activa.
    await updateOption(ws, 'priority', 'medium', { archived: true });
    expect((await dealIn(ws)).priority).toBe('low');

    session.user = asOwner(w.owner);
    const res = await patchDeal(other.id, { priority: theirs.value });
    expect(res.status).toBe(400);
    expect(((await res.json()) as { error: string }).error).toBe('invalid_option');
  });

  it('uso por opción, import por nombre y clonado sin una archivada', async () => {
    const w = await workspaceWithMember('c6-prio-misc');
    const ws = w.owner.id;
    const urgent = await addOption(ws, 'priority', 'Urgent');
    await dealIn(ws, urgent.value);
    await dealIn(w.stranger.id, 'high');
    const usage = await optionUsage(ws, 'priority');
    expect(usage[urgent.value]).toBe(1);
    expect(usage.high).toBeUndefined();

    const p = await createPipeline(ws, 'Ventas');
    await createStage(ws, p.id, { name: 'Abierto' });
    const res = await importDeals(ws, [{ name: 'Imp prio A', priority: 'urgent' }, { name: 'Imp prio B', priority: 'High' }, { name: 'Imp prio C', priority: 'whenever' }], 'skip');
    expect(res.created).toBe(3);
    expect(res.errors.some((e) => e.includes('priority') && e.includes('whenever'))).toBe(true);
    const rows = (await getDb().prepare("SELECT name, priority FROM crm_deals WHERE user_id = ? AND name LIKE 'Imp prio %'").all(ws)) as Array<{ name: string; priority: string }>;
    const byName = Object.fromEntries(rows.map((r) => [r.name, r.priority]));
    expect(byName['Imp prio A']).toBe(urgent.value);
    expect(byName['Imp prio B']).toBe('high');
    expect(byName['Imp prio C']).toBe('medium');

    const stages = [{ id: 's', is_won: 0, is_lost: 0 }];
    const base = { id: 'd', name: 'X', pipeline_id: 'p', stage_id: 's', amount: 1, currency: 'USD', close_date: null, owner_id: null, source: '', description: '', custom: '{}', priority: 'opt_old' };
    const links = { contactIds: [], companyId: null, companyIds: [] };
    expect(buildDealCloneBody(base, stages, links, '(copy)', undefined, ['low', 'medium'])).not.toHaveProperty('priority');
    expect(buildDealCloneBody({ ...base, priority: 'low' }, stages, links, '(copy)', undefined, ['low', 'medium'])).toMatchObject({ priority: 'low' });
  });

  it('import por la ruta: un nombre de varias palabras llega y se guarda con su clave', async () => {
    const w = await workspaceWithMember('c6-prio-route-import');
    const ws = w.owner.id;
    const veryHigh = await addOption(ws, 'priority', 'Very high');
    const p = await createPipeline(ws, 'Ventas');
    await createStage(ws, p.id, { name: 'Abierto' });
    session.user = asOwner(w.owner);
    const res = await importRoute.POST(
      new NextRequest('http://x/api/crm/import', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ entity: 'deals', mode: 'skip', rows: [{ name: 'Imp route prio', priority: 'Very high' }] }),
      }),
    );
    expect(res.status).toBe(200);
    const row = (await getDb().prepare("SELECT priority FROM crm_deals WHERE user_id = ? AND name = 'Imp route prio'").get(ws)) as { priority: string };
    expect(row.priority).toBe(veryHigh.value);
  });

  it('IA: el asistente ofrece y propone una prioridad propia; la ficha que lee la nombra', async () => {
    const w = await workspaceWithMember('c6-prio-ai');
    const ws = w.owner.id;
    const urgent = await addOption(ws, 'priority', 'Urgent');
    const deal = await dealIn(ws, urgent.value);
    const ctx = await buildRecordContext(ws, 'deal', deal.id, null);
    expect(ctx!.lines.find((l) => l.startsWith('Properties:'))).toContain('priority Urgent');

    const other = await dealIn(ws);
    const model = scriptedModel((i) =>
      i === 0 ? { tool: 'propose_update_field', input: { recordType: 'deal', recordId: other.id, field: 'priority', value: 'urgent' } } : { text: 'Review and confirm.' },
    );
    setAiModelOverride(model);
    const reply = await runAssistant({ workspaceId: ws, personId: ws, scope: null, request: { messages: [{ role: 'user', content: 'Make it urgent' }], locale: 'en' } });
    const tools = (model.doGenerateCalls[0].tools ?? []) as Array<{ name: string; description?: string }>;
    expect(tools.find((t) => t.name === 'propose_update_field')?.description).toContain(JSON.stringify({ name: 'Urgent', key: urgent.value }));
    expect(reply.proposals[0].request.body).toEqual({ priority: urgent.value });
    expect(reply.proposals[0].summary).toContain('Urgent');
  });
});
