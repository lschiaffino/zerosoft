import { NextRequest, NextResponse } from 'next/server';
import { getCurrentUser, realUserId } from '@/lib/session';
import { canSeeEntity, sessionScope } from '@/lib/crm-visibility';
import { createTicket, CRM_TICKET_PRIORITIES, listTickets, listTicketsForBoard, TICKET_STAGE_KINDS } from '@/lib/crm-tickets';
import { ticketCreateSchema } from '@/lib/crm-schema';
import { catchRef, crmError, CrmRefError, invalidBody, notFound, pageParams, unauthorized } from '@/lib/crm-http';
import { guardCustomWrite, hiddenFieldsFor, redactRow, sessionFieldViewer } from '@/lib/crm-field-perms';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const SORTS = ['newest', 'oldest', 'name', 'last_activity', 'priority'] as const;

function pick<T extends string>(list: readonly T[], v: string | null): T | undefined {
  return (list as readonly string[]).includes(v ?? '') ? (v as T) : undefined;
}

/**
 * Tickets del CRM que la persona ve (visibilidad por owner y equipos).
 * `view=board`: por etapa de un pipeline de tickets (`pipelineId`, si no el primero). Filtros: q, pipelineId, stageId,
 * status (open | closed), priority, owner, contactId, companyId, dealId.
 */
export async function GET(req: NextRequest) {
  const user = await getCurrentUser();
  if (!user) return unauthorized();
  const sp = req.nextUrl.searchParams;
  const { page, pageSize } = pageParams(sp);
  const scope = await sessionScope(user);
  const hidden = await hiddenFieldsFor(sessionFieldViewer(user), 'tickets');
  const priority = pick(CRM_TICKET_PRIORITIES, sp.get('priority'));
  if (sp.get('view') === 'board') {
    const stages = await listTicketsForBoard(user.id, {
      ownerScope: scope,
      pipelineId: sp.get('pipelineId') ?? undefined,
      q: sp.get('q') ?? undefined,
      owner: sp.get('owner') ?? undefined,
      priority,
    });
    return NextResponse.json({ stages: stages.map((s) => ({ ...s, tickets: s.tickets.map((t) => redactRow(t, hidden)) })) });
  }
  // Filtrar por un asociado que la persona no ve no lista nada (no dice qué tickets tiene).
  const contactId = sp.get('contactId');
  const companyId = sp.get('companyId');
  const dealId = sp.get('dealId');
  if (
    (contactId && !(await canSeeEntity(user.id, 'contact', contactId, scope))) ||
    (companyId && !(await canSeeEntity(user.id, 'company', companyId, scope))) ||
    (dealId && !(await canSeeEntity(user.id, 'deal', dealId, scope)))
  ) {
    return NextResponse.json({ rows: [], total: 0, page, pageSize });
  }
  const { rows, total } = await listTickets(user.id, {
    ownerScope: scope,
    q: sp.get('q') ?? undefined,
    pipelineId: sp.get('pipelineId') ?? undefined,
    stageId: sp.get('stageId') ?? undefined,
    owner: sp.get('owner') ?? undefined,
    contactId: contactId ?? undefined,
    companyId: companyId ?? undefined,
    dealId: dealId ?? undefined,
    status: pick(TICKET_STAGE_KINDS, sp.get('status')),
    priority,
    sort: pick(SORTS, sp.get('sort')),
    page,
    pageSize,
  });
  return NextResponse.json({ rows: rows.map((r) => redactRow(r, hidden)), total, page, pageSize });
}

export async function POST(req: NextRequest) {
  const user = await getCurrentUser();
  if (!user) return unauthorized();
  const parsed = ticketCreateSchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return invalidBody(parsed.error);
  const scope = await sessionScope(user);
  // No se cuelga un ticket de un contacto, empresa o negocio que la persona no ve.
  if (parsed.data.contactId && !(await canSeeEntity(user.id, 'contact', parsed.data.contactId, scope))) return notFound();
  if (parsed.data.companyId && !(await canSeeEntity(user.id, 'company', parsed.data.companyId, scope))) return notFound();
  if (parsed.data.dealId && !(await canSeeEntity(user.id, 'deal', parsed.data.dealId, scope))) return notFound();
  const viewer = sessionFieldViewer(user);
  const guard = await guardCustomWrite(viewer, 'tickets', '{}', parsed.data.custom);
  if (!guard.ok) return crmError(403, 'field_readonly');
  const ticket = await catchRef(createTicket(user.id, { ...parsed.data, custom: guard.custom, ownerId: parsed.data.ownerId ?? realUserId(user) }));
  if (ticket instanceof CrmRefError) return crmError(400, ticket.code);
  return NextResponse.json(redactRow(ticket, await hiddenFieldsFor(viewer, 'tickets')), { status: 201 });
}
