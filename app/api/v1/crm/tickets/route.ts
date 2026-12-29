import { NextRequest, NextResponse } from 'next/server';
import { apiError, requireApiUser } from '@/lib/api-auth';
import { apiScope, canSeeEntity, type OwnerScope } from '@/lib/crm-visibility';
import { createTicket, CRM_TICKET_PRIORITIES, listTickets, TICKET_SORTS, TICKET_STAGE_KINDS } from '@/lib/crm-tickets';
import { ticketCreateSchema } from '@/lib/crm-schema';
import { catchRef, cleanRow, CrmRefError, pageParams, refErrorMessage, zodErrorCode } from '@/lib/crm-http';
import { apiFieldViewer, guardCustomWrite, hiddenFieldsFor, redactRow } from '@/lib/crm-field-perms';
import { requestFilter } from '@/lib/crm-filter-http';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

function pick<T extends string>(list: readonly T[], v: string | null): T | undefined {
  return (list as readonly string[]).includes(v ?? '') ? (v as T) : undefined;
}

/** Un contacto, una empresa o un negocio que la key no ve no existe para ella. */
async function refsVisible(ws: string, refs: { contactId?: string | null; companyId?: string | null; dealId?: string | null }, scope: OwnerScope) {
  if (refs.contactId && !(await canSeeEntity(ws, 'contact', refs.contactId, scope))) return 'invalid_contact';
  if (refs.companyId && !(await canSeeEntity(ws, 'company', refs.companyId, scope))) return 'invalid_company';
  if (refs.dealId && !(await canSeeEntity(ws, 'deal', refs.dealId, scope))) return 'invalid_deal';
  return null;
}

/**
 * Tickets que ve quien creó la key. Filtros: q, pipelineId, stageId, status (open | closed), priority,
 * ownerId, contactId, companyId, dealId, listId, filters (filtro avanzado, el modelo del listado) y sort.
 */
export async function GET(req: NextRequest) {
  const auth = await requireApiUser(req, 'crm:read');
  if ('res' in auth) return auth.res;
  const sp = req.nextUrl.searchParams;
  const { page, pageSize } = pageParams(sp);
  const scope = await apiScope(auth);
  // Filtrar por un asociado que la key no ve no lista nada (no dice qué tickets tiene).
  const refs = { contactId: sp.get('contactId'), companyId: sp.get('companyId'), dealId: sp.get('dealId') };
  if (await refsVisible(auth.user.id, refs, scope)) return NextResponse.json({ tickets: [], total: 0, page, pageSize });
  const viewer = apiFieldViewer(auth);
  const filter = await requestFilter(sp, 'tickets', { viewer, viewerId: auth.personId, timeZone: sp.get('tz') });
  if ('error' in filter) return apiError(400, 'invalid_filter', 'The filters parameter is not valid: unknown property or operator, a missing value, or too many groups.');
  const { rows, total } = await listTickets(auth.user.id, {
    ownerScope: scope,
    filters: filter.filters,
    customTypes: filter.customTypes,
    filterEnv: filter.filterEnv,
    q: sp.get('q') ?? undefined,
    pipelineId: sp.get('pipelineId') ?? undefined,
    stageId: sp.get('stageId') ?? undefined,
    owner: sp.get('ownerId') ?? undefined,
    contactId: refs.contactId ?? undefined,
    companyId: refs.companyId ?? undefined,
    dealId: refs.dealId ?? undefined,
    listId: sp.get('listId') ?? undefined,
    status: pick(TICKET_STAGE_KINDS, sp.get('status')),
    priority: pick(CRM_TICKET_PRIORITIES, sp.get('priority')),
    sort: pick(TICKET_SORTS, sp.get('sort')),
    page,
    pageSize,
  });
  const hidden = await hiddenFieldsFor(viewer, 'tickets');
  return NextResponse.json({ tickets: rows.map((r) => cleanRow(redactRow(r, hidden))), total, page, pageSize });
}

export async function POST(req: NextRequest) {
  const auth = await requireApiUser(req, 'crm:write');
  if ('res' in auth) return auth.res;
  const parsed = ticketCreateSchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return apiError(400, zodErrorCode(parsed.error), 'The request body is not valid.');
  const scope = await apiScope(auth);
  const badRef = await refsVisible(auth.user.id, parsed.data, scope);
  if (badRef) return apiError(400, badRef, 'A referenced record does not exist.');
  const viewer = apiFieldViewer(auth);
  const guard = await guardCustomWrite(viewer, 'tickets', '{}', parsed.data.custom);
  if (!guard.ok) return apiError(403, 'field_readonly', 'A property in the body is read-only for this key.');
  const ticket = await catchRef(createTicket(auth.user.id, { ...parsed.data, custom: guard.custom, ownerId: parsed.data.ownerId ?? auth.personId }));
  if (ticket instanceof CrmRefError) return apiError(400, ticket.code, refErrorMessage(ticket.code));
  return NextResponse.json(cleanRow(redactRow(ticket, await hiddenFieldsFor(viewer, 'tickets'))), { status: 201 });
}
