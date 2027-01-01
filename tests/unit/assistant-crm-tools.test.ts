import { describe, expect, it, vi } from 'vitest';
import { upsertUser } from '@/lib/db';
import { createPipeline, createStage } from '@/lib/crm';
import type { SessionUser } from '@/lib/session';
import { toolCtx, type ReadTool, type WriteTool } from '@/lib/assistant/registry';
import { runCatalog } from '@/lib/assistant/tools-catalog';
import { crmTools } from '@/lib/assistant/tools-crm';
import { ALL_TOOLS } from '@/lib/assistant/tools';
import { getOperation, type Operation } from '@/lib/mcp/catalog';

vi.mock('next-auth', async (orig) => ({ ...(await orig<object>()), getServerSession: async () => null }));
process.env.NEXTAUTH_URL = 'https://zerosoft.test';
process.env.RATE_LIMIT_DISABLED = 'true';

const uid = () => Math.random().toString(36).slice(2, 8);
const read = (name: string) => crmTools.find((t) => t.name === name) as ReadTool;
const write = (name: string) => crmTools.find((t) => t.name === name) as WriteTool;

async function workspace() {
  const id = `ac-${uid()}`;
  const u = await upsertUser({ id, email: `${id}@example.com`, name: id, image: null });
  const ctx = toolCtx({ ...u, role: 'owner', apps: '*' } as SessionUser, 'en');
  const call = async (op: string, args: Record<string, unknown>) => {
    const r = (await runCatalog(ctx, getOperation(op) as Operation, args, { confirm: true })) as { ok: boolean; data?: unknown };
    if (!r.ok) throw new Error(`${op}: ${JSON.stringify(r)}`);
    return r.data;
  };
  return { ctx, call };
}

async function seed() {
  const w = await workspace();
  const tag = uid();
  for (const n of ['Ana', 'Bruno', 'Carla']) await w.call('v1.crm.contacts.create', { body: { firstName: `${n}${tag}`, email: `${n.toLowerCase()}${tag}@example.com` } });
  const p = await createPipeline(w.ctx.workspaceId, `Sales ${tag}`);
  const st1 = (await createStage(w.ctx.workspaceId, p.id, { name: 'Qualified', probability: 20 }))!;
  const st2 = (await createStage(w.ctx.workspaceId, p.id, { name: 'Proposal', probability: 60 }))!;
  const pipe = { id: p.id, name: p.name, stages: [st1, st2] };
  const d1 = (await w.call('v1.crm.deals.create', { body: { name: `Deal A ${tag}`, amount: 1000, pipelineId: pipe.id, stageId: pipe.stages[0].id } })) as { id: string };
  await w.call('v1.crm.deals.create', { body: { name: `Deal B ${tag}`, amount: 500, pipelineId: pipe.id, stageId: pipe.stages[0].id } });
  return { ...w, tag, pipe, dealId: d1.id };
}

describe('herramientas del CRM del asistente', () => {
  it('están registradas', () => {
    for (const t of crmTools) expect(ALL_TOOLS.some((x) => x.name === t.name)).toBe(true);
  });

  it('crm_contacts y crm_deals dan el total real', async () => {
    const s = await seed();
    const c = (await read('crm_contacts').run(s.ctx, { query: s.tag })) as { total: number; contacts: Array<{ name: string }> };
    expect(c.total).toBe(3);
    const d = (await read('crm_deals').run(s.ctx, { query: s.tag, pipeline: `Sales ${s.tag}` })) as { total: number; amount: number; deals: unknown[] };
    expect(d.total).toBe(2);
    expect(d.amount).toBe(1500);
    expect(await read('crm_deals').run(s.ctx, { pipeline: 'no such pipeline' })).toMatchObject({ error: 'pipeline_not_found' });
  });

  it('crm_record trae el deal; otro workspace no lo ve ni lo cuenta', async () => {
    const s = await seed();
    const one = (await read('crm_record').run(s.ctx, { type: 'deal', id: s.dealId })) as { record: unknown };
    expect(JSON.stringify(one.record)).toContain(`Deal A ${s.tag}`);
    const other = await workspace();
    expect(((await read('crm_contacts').run(other.ctx, { query: s.tag })) as { total: number }).total).toBe(0);
    expect(await read('crm_deals').run(other.ctx, { pipeline: `Sales ${s.tag}` })).toMatchObject({ error: 'pipeline_not_found' });
    expect(await read('crm_record').run(other.ctx, { type: 'deal', id: s.dealId })).toMatchObject({ error: 'not_found' });
    expect(await write('propose_crm_update_deal').prepare(other.ctx, { deal: s.dealId, amount: 1 })).toMatchObject({ error: 'not_found' });
    expect(await write('propose_crm_note').prepare(other.ctx, { type: 'deal', id: s.dealId, text: 'x' })).toMatchObject({ error: 'not_found' });
    expect(await write('propose_crm_update_deal').execute(other.ctx, { dealId: s.dealId, body: { amount: 1 } })).toMatchObject({ ok: false });
  });

  it('cambios con confirmación: monto, etapa, nota y tarea', async () => {
    const s = await seed();
    const upd = (await write('propose_crm_update_deal').prepare(s.ctx, { deal: s.dealId, amount: 2500 })) as { input: Record<string, unknown> };
    expect(await write('propose_crm_update_deal').execute(s.ctx, upd.input)).toMatchObject({ ok: true });
    const after = (await read('crm_deals').run(s.ctx, { query: `Deal A ${s.tag}`, pipeline: `Sales ${s.tag}` })) as { deals: Array<{ amount: number }> };
    expect(after.deals[0].amount).toBe(2500);

    const target = s.pipe.stages[1];
    if (target) {
      const mv = (await write('propose_crm_move_deal').prepare(s.ctx, { deal: s.dealId, stage: target.name })) as { input: Record<string, unknown> };
      expect(await write('propose_crm_move_deal').execute(s.ctx, mv.input)).toMatchObject({ ok: true });
      const moved = (await read('crm_deals').run(s.ctx, { query: `Deal A ${s.tag}`, pipeline: `Sales ${s.tag}` })) as { deals: Array<{ stage: string }> };
      expect(moved.deals[0].stage).toBe(target.name);
    }
    expect(await write('propose_crm_move_deal').prepare(s.ctx, { deal: s.dealId, stage: 'zzz no stage' })).toMatchObject({ error: 'invalid_stage' });

    const note = (await write('propose_crm_note').prepare(s.ctx, { type: 'deal', id: s.dealId, text: 'Call went well.' })) as { input: Record<string, unknown> };
    expect(await write('propose_crm_note').execute(s.ctx, note.input)).toMatchObject({ ok: true });
    const task = (await write('propose_crm_task').prepare(s.ctx, { subject: 'Send proposal', due: '2027-01-15', type: 'deal', id: s.dealId })) as { input: Record<string, unknown> };
    expect(await write('propose_crm_task').execute(s.ctx, task.input)).toMatchObject({ ok: true });
    const rec = (await read('crm_record').run(s.ctx, { type: 'deal', id: s.dealId })) as { activity: unknown[] };
    expect(JSON.stringify(rec.activity)).toContain('Call went well.');
  });
});

describe('modelo de prueba', () => {
  it('"how many contacts" va a crm_contacts', async () => {
    const { fakeAssistantStep } = await import('@/lib/assistant/fake');
    const step = (system: string) => fakeAssistantStep({ system, toolResults: [], userTexts: ['how many contacts do I have?'], userFiles: [] });
    expect(step('Apps they can use here: crm.')).toEqual({ tool: 'crm_contacts', input: {} });
    expect(step('Apps they can use here: track.')).toEqual({ text: 'I cannot use CRM in this workspace.' });
  });
});
