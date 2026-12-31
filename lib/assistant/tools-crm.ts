/**
 * Más herramientas del CRM para el asistente (crm_search, crm_list_deals,
 * crm_pipelines, crm_tasks y las de crear siguen en tools.ts).
 *
 * Lectura: contactos, empresas y deals con filtros y el total real (las
 * mismas funciones de lista que la app, con el alcance de quien pide y sin
 * los campos que no puede ver), totales de deals por pipeline, y el detalle
 * de un registro con su actividad. Escritura (con confirmación): mover un
 * deal de etapa, cambiar sus datos, dejar una nota y crear una tarea.
 *
 * El detalle y todas las escrituras pasan por las operaciones del catálogo
 * (las rutas /api/v1/crm/... como la persona): así cumplen exactamente los
 * mismos chequeos que la API (registros ocultos, acceso de edición, permisos
 * por campo, reglas del pipeline y aprobaciones).
 */
import { z } from 'zod';
import { dealTotals, listCompanies, listContacts, listDeals, listPipelinesWithStages } from '../crm';
import { hiddenFieldsFor, redactRow, sessionFieldViewer } from '../crm-field-perms';
import { OWNER_UNASSIGNED } from '../crm-filter-model';
import { sessionScope } from '../crm-visibility';
import { getOperation, type Operation } from '../mcp/catalog';
import { readTool, writeTool, type AssistantTool, type ToolCtx } from './registry';
import { runCatalog } from './tools-catalog';
import type { InvokeResult } from '../mcp/invoke';

const norm = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().trim();
function byName<T>(rows: T[], name: string, get: (r: T) => string): T | undefined {
  const n = norm(name);
  return rows.find((r) => norm(get(r)) === n) ?? rows.find((r) => norm(get(r)).includes(n));
}
const day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
const PAGE = 25;

const ENTITY_PATH = { contact: 'contacts', company: 'companies', deal: 'deals' } as const;
type Entity = keyof typeof ENTITY_PATH;

/** Lo que devuelve una operación del catálogo: data solo viene cuando la operación corrió. */
type OpResult = { ok: boolean; status: number; data?: unknown; error?: string; message?: string; truncated?: boolean; page?: InvokeResult['page'] };

async function op(ctx: ToolCtx, id: string, args: Record<string, unknown>, confirm = false): Promise<OpResult> {
  const operation = getOperation(id) as Operation | null;
  if (!operation) return { ok: false as const, status: 500, error: 'unknown_operation' };
  return runCatalog(ctx, operation, args, confirm ? { confirm: true } : {});
}

/** "me" → quien pide; "none" → sin owner. */
function ownerOf(ctx: ToolCtx, owner: 'me' | 'none' | undefined): string | undefined {
  return owner === 'me' ? ctx.personId : owner === 'none' ? OWNER_UNASSIGNED : undefined;
}

async function pipelineFor(ctx: ToolCtx, name: string | undefined) {
  const pipelines = await listPipelinesWithStages(ctx.workspaceId, await sessionScope(ctx.user));
  const p = name ? byName(pipelines, name, (x) => x.name) : pipelines[0];
  return { pipeline: p, pipelines };
}

const contactName = (c: { first_name: string; last_name: string; email: string }) => `${c.first_name} ${c.last_name}`.trim() || c.email || 'Unnamed';

export const crmTools: AssistantTool[] = [
  readTool({
    name: 'crm_contacts',
    app: 'crm',
    description:
      'Count and list CRM contacts I can see, with filters: text (name, email, phone), owner ("me" or "none"), lifecycle stage, lead status, source, tag, created between dates (YYYY-MM-DD), no activity. Returns the exact total and up to 25 contacts per page. Use it for any "how many contacts…" question: never estimate.',
    input: z.object({
      query: z.string().trim().max(200).optional(),
      owner: z.enum(['me', 'none']).optional(),
      lifecycle: z.string().trim().max(60).optional(),
      leadStatus: z.string().trim().max(60).optional(),
      source: z.string().trim().max(60).optional(),
      tag: z.string().trim().max(60).optional(),
      createdFrom: day.optional(),
      createdTo: day.optional(),
      noActivity: z.boolean().optional(),
      page: z.number().int().min(1).max(100).optional(),
    }),
    run: async (ctx, f) => {
      const hidden = await hiddenFieldsFor(sessionFieldViewer(ctx.user), 'contacts');
      const { rows, total } = await listContacts(ctx.workspaceId, {
        ownerScope: await sessionScope(ctx.user),
        q: f.query,
        owner: ownerOf(ctx, f.owner),
        lifecycle: f.lifecycle,
        leadStatus: f.leadStatus,
        source: f.source,
        tag: f.tag,
        createdFrom: f.createdFrom,
        createdTo: f.createdTo,
        activityNone: f.noActivity,
        page: f.page ?? 1,
        pageSize: PAGE,
      } as Parameters<typeof listContacts>[1]);
      return {
        total,
        page: f.page ?? 1,
        hasMore: (f.page ?? 1) * PAGE < total,
        contacts: rows.map((r) => redactRow(r, hidden)).map((c) => ({
          id: c.id,
          name: contactName(c),
          email: c.email || null,
          company: c.company_name,
          lifecycle: c.lifecycle_stage || null,
          leadStatus: c.lead_status || null,
          href: `/app/crm/contacts/${c.id}`,
        })),
      };
    },
  }),
  readTool({
    name: 'crm_companies',
    app: 'crm',
    description: 'Count and list CRM companies I can see, with filters: text (name, domain), owner ("me" or "none"), industry, lifecycle stage, tag, created between dates. Returns the exact total and up to 25 per page.',
    input: z.object({
      query: z.string().trim().max(200).optional(),
      owner: z.enum(['me', 'none']).optional(),
      industry: z.string().trim().max(100).optional(),
      lifecycle: z.string().trim().max(60).optional(),
      tag: z.string().trim().max(60).optional(),
      createdFrom: day.optional(),
      createdTo: day.optional(),
      page: z.number().int().min(1).max(100).optional(),
    }),
    run: async (ctx, f) => {
      const hidden = await hiddenFieldsFor(sessionFieldViewer(ctx.user), 'companies');
      const { rows, total } = await listCompanies(ctx.workspaceId, {
        ownerScope: await sessionScope(ctx.user),
        q: f.query,
        owner: ownerOf(ctx, f.owner),
        industry: f.industry,
        lifecycle: f.lifecycle,
        tag: f.tag,
        createdFrom: f.createdFrom,
        createdTo: f.createdTo,
        page: f.page ?? 1,
        pageSize: PAGE,
      } as Parameters<typeof listCompanies>[1]);
      return {
        total,
        page: f.page ?? 1,
        hasMore: (f.page ?? 1) * PAGE < total,
        companies: rows.map((r) => redactRow(r, hidden)).map((c) => ({ id: c.id, name: c.name, domain: c.domain || null, industry: c.industry || null, contacts: c.contact_count, href: `/app/crm/companies/${c.id}` })),
      };
    },
  }),
  readTool({
    name: 'crm_deals',
    app: 'crm',
    description:
      'Count, total and list CRM deals of one pipeline (by name; the first one if not given), with filters: stage, owner ("me" or "none"), text, created or closing between dates (YYYY-MM-DD), stalled. Returns the exact count, the total amount, the weighted amount and what was won, plus up to 25 deals per page. Use it for "how many deals / how much is in the pipeline" questions.',
    input: z.object({
      pipeline: z.string().trim().max(100).optional(),
      stage: z.string().trim().max(100).optional(),
      owner: z.enum(['me', 'none']).optional(),
      query: z.string().trim().max(200).optional(),
      createdFrom: day.optional(),
      createdTo: day.optional(),
      closeFrom: day.optional(),
      closeTo: day.optional(),
      stalled: z.boolean().optional(),
      page: z.number().int().min(1).max(100).optional(),
    }),
    run: async (ctx, f) => {
      const { pipeline, pipelines } = await pipelineFor(ctx, f.pipeline);
      if (!pipeline) return { error: 'pipeline_not_found', hint: { pipelines: pipelines.map((p) => p.name) } };
      let stageId: string | undefined;
      if (f.stage) {
        const s = byName(pipeline.stages, f.stage, (x) => x.name);
        if (!s) return { error: 'stage_not_found', hint: { stages: pipeline.stages.map((x) => x.name) } };
        stageId = s.id;
      }
      const filter = {
        pipelineId: pipeline.id,
        ownerScope: await sessionScope(ctx.user),
        stageId,
        owner: ownerOf(ctx, f.owner),
        q: f.query,
        createdFrom: f.createdFrom,
        createdTo: f.createdTo,
        closeFrom: f.closeFrom,
        closeTo: f.closeTo,
        stalled: f.stalled,
      } as Parameters<typeof dealTotals>[1];
      const hidden = await hiddenFieldsFor(sessionFieldViewer(ctx.user), 'deals');
      const showAmount = !hidden.has('amount');
      const [{ rows, total }, totals] = await Promise.all([listDeals(ctx.workspaceId, { ...filter, page: f.page ?? 1, pageSize: PAGE } as Parameters<typeof listDeals>[1]), dealTotals(ctx.workspaceId, filter)]);
      const stageName = new Map(pipeline.stages.map((s) => [s.id, s.name]));
      return {
        pipeline: pipeline.name,
        total,
        ...(showAmount ? { amount: totals.amount, weighted: Math.round(totals.weighted), won: totals.won } : {}),
        page: f.page ?? 1,
        hasMore: (f.page ?? 1) * PAGE < total,
        deals: rows.map((r) => redactRow(r, hidden)).map((d) => ({
          id: d.id,
          name: d.name,
          stage: d.stage_name ?? stageName.get(d.stage_id) ?? null,
          ...(showAmount ? { amount: d.amount, currency: d.currency } : {}),
          closeDate: d.close_date?.slice(0, 10) ?? null,
          company: d.company_name,
          href: `/app/crm/deals/${d.id}`,
        })),
      };
    },
  }),
  readTool({
    name: 'crm_record',
    app: 'crm',
    description: 'One CRM contact, company or deal by id (from crm_search or the lists): its properties, associations and latest activity (notes, calls, emails, meetings, tasks).',
    input: z.object({ type: z.enum(['contact', 'company', 'deal']), id: z.string().trim().min(1).max(64) }),
    run: async (ctx, { type, id }) => {
      const got = await op(ctx, `v1.crm.${ENTITY_PATH[type as Entity]}.get`, { path: { id } });
      if (!got.ok) return { error: got.status === 404 || got.status === 403 ? 'not_found' : 'error' };
      const act = await op(ctx, 'v1.crm.activities.list', { query: { [`${type}Id`]: id, limit: '15' } });
      const activities = act.ok ? ((act.data as { activities?: unknown[] } | unknown[] | undefined) ?? []) : [];
      return { record: got.data, activity: Array.isArray(activities) ? activities.slice(0, 15) : ((activities as { activities?: unknown[] }).activities ?? []).slice(0, 15), href: `/app/crm/${ENTITY_PATH[type as Entity]}/${id}` };
    },
  }),
  writeTool({
    name: 'propose_crm_move_deal',
    app: 'crm',
    description: 'Prepare moving a CRM deal I can edit to another stage of its pipeline (by stage name). The pipeline rules, required fields and approvals of the app apply. The person confirms first.',
    input: z.object({ deal: z.string().trim().min(1).max(64).describe('Deal id.'), stage: z.string().trim().min(1).max(100), lostReason: z.string().trim().max(500).optional() }),
    prepare: async (ctx, input) => {
      const got = await op(ctx, 'v1.crm.deals.get', { path: { id: input.deal } });
      if (!got.ok) return { error: 'not_found' };
      const deal = ((got.data as { deal?: Record<string, unknown> }).deal ?? got.data) as { id: string; name: string; pipeline_id: string; stage_id: string };
      const pipelines = await listPipelinesWithStages(ctx.workspaceId, await sessionScope(ctx.user));
      const p = pipelines.find((x) => x.id === deal.pipeline_id);
      const to = p && byName(p.stages, input.stage, (s) => s.name);
      if (!p || !to) return { error: 'invalid_stage', hint: { stages: p?.stages.map((s) => s.name) ?? [] } };
      const from = p.stages.find((s) => s.id === deal.stage_id)?.name ?? '—';
      return {
        summary: `Move "${deal.name}" to ${to.name}`,
        details: [{ label: 'Stage', before: from, after: to.name }, ...(input.lostReason ? [{ label: 'Lost reason', after: input.lostReason }] : [])],
        input: { dealId: deal.id, stageId: to.id, lostReason: input.lostReason },
      };
    },
    execute: async (ctx, input) => {
      const r = await op(ctx, 'v1.crm.deals.move', { path: { id: String(input.dealId) }, body: { stageId: String(input.stageId), ...(input.lostReason ? { lostReason: String(input.lostReason) } : {}) } }, true);
      if (!r.ok) return { ok: false, error: (r as { error?: string }).error ?? `status_${r.status}`, ...(r.data ? { detail: r.data } : {}) };
      return { ok: true, message: 'Deal moved.', href: `/app/crm/deals/${String(input.dealId)}` };
    },
  }),
  writeTool({
    name: 'propose_crm_update_deal',
    app: 'crm',
    description: 'Prepare changes to a CRM deal I can edit: name, amount, close date (YYYY-MM-DD, or "none"), next step. Only what is passed changes. The person confirms first.',
    input: z.object({
      deal: z.string().trim().min(1).max(64).describe('Deal id.'),
      name: z.string().trim().min(1).max(500).optional(),
      amount: z.number().min(0).optional(),
      closeDate: z.string().regex(/^(\d{4}-\d{2}-\d{2}|none)$/).optional(),
      nextStep: z.string().trim().max(500).optional(),
    }),
    prepare: async (ctx, input) => {
      const got = await op(ctx, 'v1.crm.deals.get', { path: { id: input.deal } });
      if (!got.ok) return { error: 'not_found' };
      const deal = ((got.data as { deal?: Record<string, unknown> }).deal ?? got.data) as { id: string; name: string; amount?: number; close_date?: string | null; next_step?: string };
      const body: Record<string, unknown> = {};
      const details: Array<{ label: string; before?: string; after: string }> = [];
      if (input.name) {
        body.name = input.name;
        details.push({ label: 'Name', before: deal.name, after: input.name });
      }
      if (input.amount !== undefined) {
        body.amount = input.amount;
        details.push({ label: 'Amount', before: deal.amount !== undefined ? String(deal.amount) : '—', after: String(input.amount) });
      }
      if (input.closeDate) {
        body.closeDate = input.closeDate === 'none' ? null : input.closeDate;
        details.push({ label: 'Close date', before: deal.close_date?.slice(0, 10) ?? '—', after: input.closeDate === 'none' ? '—' : input.closeDate });
      }
      if (input.nextStep !== undefined) {
        body.nextStep = input.nextStep;
        details.push({ label: 'Next step', before: deal.next_step || '—', after: input.nextStep || '—' });
      }
      if (!details.length) return { error: 'nothing_to_change' };
      return { summary: `Update "${deal.name}"`, details, input: { dealId: deal.id, body } };
    },
    execute: async (ctx, input) => {
      const r = await op(ctx, 'v1.crm.deals.update', { path: { id: String(input.dealId) }, body: input.body as Record<string, unknown> }, true);
      if (!r.ok) return { ok: false, error: (r as { error?: string }).error ?? `status_${r.status}` };
      return { ok: true, message: 'Deal updated.', href: `/app/crm/deals/${String(input.dealId)}` };
    },
  }),
  writeTool({
    name: 'propose_crm_note',
    app: 'crm',
    description: 'Prepare a note on a CRM contact, company or deal I can see (by id). The person confirms first.',
    input: z.object({ type: z.enum(['contact', 'company', 'deal']), id: z.string().trim().min(1).max(64), text: z.string().trim().min(1).max(20000) }),
    prepare: async (ctx, input) => {
      const got = await op(ctx, `v1.crm.${ENTITY_PATH[input.type as Entity]}.get`, { path: { id: input.id } });
      if (!got.ok) return { error: 'not_found' };
      return {
        summary: `Add a note to this ${input.type}`,
        details: [{ label: 'Note', after: input.text.slice(0, 300) }],
        input: { type: input.type, id: input.id, text: input.text },
      };
    },
    execute: async (ctx, input) => {
      const type = String(input.type) as Entity;
      const r = await op(ctx, 'v1.crm.activities.create', { body: { type: 'note', body: String(input.text), bodyFormat: 'text', [`${type}Id`]: String(input.id) } }, true);
      if (!r.ok) return { ok: false, error: (r as { error?: string }).error ?? `status_${r.status}` };
      return { ok: true, message: 'Note added.', href: `/app/crm/${ENTITY_PATH[type]}/${String(input.id)}` };
    },
  }),
  writeTool({
    name: 'propose_crm_task',
    app: 'crm',
    description: 'Prepare a CRM task for me (or linked to a contact, company or deal by id), with an optional due date (YYYY-MM-DD) and priority. The person confirms first.',
    input: z.object({
      subject: z.string().trim().min(1).max(500),
      due: day.optional(),
      priority: z.enum(['low', 'medium', 'high']).optional(),
      type: z.enum(['contact', 'company', 'deal']).optional(),
      id: z.string().trim().min(1).max(64).optional(),
    }),
    prepare: async (ctx, input) => {
      if ((input.type && !input.id) || (!input.type && input.id)) return { error: 'type_and_id_together' };
      if (input.type && input.id) {
        const got = await op(ctx, `v1.crm.${ENTITY_PATH[input.type as Entity]}.get`, { path: { id: input.id } });
        if (!got.ok) return { error: 'not_found' };
      }
      return {
        summary: `Create task "${input.subject}"`,
        details: [
          { label: 'Task', after: input.subject },
          ...(input.due ? [{ label: 'Due', after: input.due }] : []),
          ...(input.priority ? [{ label: 'Priority', after: input.priority }] : []),
        ],
        input: { subject: input.subject, due: input.due, priority: input.priority, type: input.type, id: input.id },
      };
    },
    execute: async (ctx, input) => {
      const body: Record<string, unknown> = { subject: String(input.subject), ownerId: ctx.personId };
      if (input.due) body.dueAt = String(input.due);
      if (input.priority) body.priority = String(input.priority);
      if (input.type && input.id) body[`${String(input.type)}Id`] = String(input.id);
      const r = await op(ctx, 'v1.crm.tasks.create', { body }, true);
      if (!r.ok) return { ok: false, error: (r as { error?: string }).error ?? `status_${r.status}` };
      return { ok: true, message: 'Task created.', href: '/app/crm/tasks' };
    },
  }),
];
