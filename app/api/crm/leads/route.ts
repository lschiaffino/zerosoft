import { NextRequest, NextResponse } from 'next/server';
import { getCurrentUser, isWorkspaceAdmin, realUserId } from '@/lib/session';
import { leadCreatableStageIds } from '@/lib/crm-object-rules';
import { canSeeEntity, sessionScope } from '@/lib/crm-visibility';
import { createLead, ensureLeadStages, listLeads } from '@/lib/crm-leads';
import { leadCreateSchema } from '@/lib/crm-schema';
import { catchRef, crmError, CrmRefError, invalidBody, notFound, pageParams, unauthorized } from '@/lib/crm-http';
import { guardCustomWrite, hiddenFieldsFor, redactRow, sessionFieldViewer } from '@/lib/crm-field-perms';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const SORTS = ['newest', 'oldest', 'name', 'last_activity'] as const;
const STATUSES = ['open', 'qualified', 'disqualified'] as const;

export async function GET(req: NextRequest) {
  const user = await getCurrentUser();
  if (!user) return unauthorized();
  const sp = req.nextUrl.searchParams;
  const { page, pageSize } = pageParams(sp);
  const sort = sp.get('sort');
  const status = sp.get('status');
  const scope = await sessionScope(user);
  // Filtrar por un contacto o una empresa que la persona no ve no lista nada (no dice qué leads tiene).
  const contactId = sp.get('contactId');
  const companyId = sp.get('companyId');
  if ((contactId && !(await canSeeEntity(user.id, 'contact', contactId, scope))) || (companyId && !(await canSeeEntity(user.id, 'company', companyId, scope)))) {
    return NextResponse.json({ rows: [], total: 0, page, pageSize });
  }
  const { rows, total } = await listLeads(user.id, {
    ownerScope: scope,
    q: sp.get('q') ?? undefined,
    stageId: sp.get('stageId') ?? undefined,
    owner: sp.get('owner') ?? undefined,
    contactId: sp.get('contactId') ?? undefined,
    companyId: sp.get('companyId') ?? undefined,
    status: (STATUSES as readonly string[]).includes(status ?? '') ? (status as (typeof STATUSES)[number]) : undefined,
    sort: (SORTS as readonly string[]).includes(sort ?? '') ? (sort as (typeof SORTS)[number]) : undefined,
    page,
    pageSize,
  });
  const hidden = await hiddenFieldsFor(sessionFieldViewer(user), 'leads');
  return NextResponse.json({ rows: rows.map((r) => redactRow(r, hidden)), total, page, pageSize });
}

export async function POST(req: NextRequest) {
  const user = await getCurrentUser();
  if (!user) return unauthorized();
  const parsed = leadCreateSchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return invalidBody(parsed.error);
  const scope = await sessionScope(user);
  // No se cuelga un lead de un contacto o empresa que la persona no ve.
  if (parsed.data.contactId && !(await canSeeEntity(user.id, 'contact', parsed.data.contactId, scope))) return notFound();
  if (parsed.data.companyId && !(await canSeeEntity(user.id, 'company', parsed.data.companyId, scope))) return notFound();
  const guard = await guardCustomWrite(sessionFieldViewer(user), 'leads', '{}', parsed.data.custom);
  if (!guard.ok) return crmError(403, 'field_readonly');
  // "Crear leads solo en estas etapas": la cumplen las personas sin rol de admin. Sin etapa pedida, la primera abierta de las permitidas.
  let stageId = parsed.data.stageId;
  const allowed = isWorkspaceAdmin(user) ? null : await leadCreatableStageIds(user.id);
  if (allowed) {
    if (stageId && !allowed.has(stageId)) return crmError(409, 'lead_rule_create');
    if (!stageId) {
      const stages = (await ensureLeadStages(user.id)).filter((s) => allowed.has(s.id));
      stageId = (stages.find((s) => s.kind === 'open') ?? stages[0])?.id;
    }
  }
  const lead = await catchRef(createLead(user.id, { ...parsed.data, stageId, custom: guard.custom, ownerId: parsed.data.ownerId ?? realUserId(user) }));
  if (lead instanceof CrmRefError) return crmError(400, lead.code);
  return NextResponse.json(redactRow(lead, await hiddenFieldsFor(sessionFieldViewer(user), 'leads')), { status: 201 });
}
