import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { getCurrentUser } from '@/lib/session';
import { canSeeActivity, canSeeOwnedRow, canSeeOwner, canSeeRecord, sessionScope } from '@/lib/crm-visibility';
import { getRecord } from '@/lib/crm-objects';
import { listTimeline } from '@/lib/crm';
import { sessionChatReader } from '@/lib/crm-chat-privacy';
import { buildRecordTimeline, pinOnRecord, type TimelineRecordKind } from '@/lib/crm-timeline';
import { crmError, invalidBody, notFound, unauthorized } from '@/lib/crm-http';
import { requestLocale } from '@/lib/request-locale';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const TABLES = { contact: 'crm_contacts', company: 'crm_companies', deal: 'crm_deals' } as const;
const kindSchema = z.enum(['contact', 'company', 'deal']);

/** "Ver más" del timeline de una ficha: la página siguiente de actividades (con las de sus asociados) y de threads de email. */
export async function GET(req: NextRequest) {
  const user = await getCurrentUser();
  if (!user) return unauthorized();
  const sp = req.nextUrl.searchParams;
  const kind = kindSchema.safeParse(sp.get('kind'));
  const id = sp.get('id') ?? '';
  const offset = Number(sp.get('offset') ?? '0');
  // Lead (vista previa): sus últimas actividades propias, como el timeline de su ficha.
  if (sp.get('kind') === 'lead') {
    if (!id) return crmError(400, 'invalid_input');
    const scope = await sessionScope(user);
    if (!(await canSeeOwnedRow(user.id, 'crm_leads', id, scope))) return notFound();
    const chatReader = await sessionChatReader(user, requestLocale(req.cookies.get('NEXT_LOCALE')?.value, req.headers.get('accept-language')));
    const items = await listTimeline(user.id, { leadId: id, limit: 20, chatReader, ownerScope: scope });
    return NextResponse.json({ items, hasMore: false, nextOffset: items.length });
  }
  // Ticket (ficha y vista previa): sus últimas actividades propias.
  if (sp.get('kind') === 'ticket') {
    if (!id) return crmError(400, 'invalid_input');
    const scope = await sessionScope(user);
    if (!(await canSeeOwnedRow(user.id, 'crm_tickets', id, scope))) return notFound();
    const chatReader = await sessionChatReader(user, requestLocale(req.cookies.get('NEXT_LOCALE')?.value, req.headers.get('accept-language')));
    const items = await listTimeline(user.id, { ticketId: id, limit: 50, chatReader, ownerScope: scope });
    return NextResponse.json({ items, hasMore: false, nextOffset: items.length });
  }
  // Registro de objeto propio (vista previa): sus últimas actividades, como el timeline de su ficha.
  if (sp.get('kind') === 'objectRecord') {
    if (!id) return crmError(400, 'invalid_input');
    const scope = await sessionScope(user);
    const record = await getRecord(user.id, id);
    if (!record || !canSeeOwner(scope, record.owner_id, user.id)) return notFound();
    const chatReader = await sessionChatReader(user, requestLocale(req.cookies.get('NEXT_LOCALE')?.value, req.headers.get('accept-language')));
    // Sin la cola ni el recordatorio de las tareas, como la ficha (la cola puede ser privada de otra persona).
    const items = (await listTimeline(user.id, { objectRecordId: id, limit: 20, chatReader, ownerScope: scope })).map((a) => ({
      ...a,
      queue_id: null,
      reminder_at: null,
      reminder_sent_at: null,
    }));
    return NextResponse.json({ items, hasMore: false, nextOffset: items.length });
  }
  // offset: la siguiente página de actividades ("none": ya están todas); emailOffset: la de threads de email.
  const actOffset = sp.get('offset') === 'none' ? null : offset;
  const rawEmail = sp.get('emailOffset');
  const emailOffset = rawEmail === null ? undefined : rawEmail === 'none' ? null : Number(rawEmail);
  const badOffset = (n: number | null | undefined) => n != null && (!Number.isInteger(n) || n < 0 || n > 100_000);
  if (!kind.success || !id || badOffset(actOffset) || badOffset(emailOffset)) return crmError(400, 'invalid_input');
  const scope = await sessionScope(user);
  if (!(await canSeeRecord(user.id, TABLES[kind.data], id, scope))) return notFound();
  const chatReader = await sessionChatReader(user, requestLocale(req.cookies.get('NEXT_LOCALE')?.value, req.headers.get('accept-language')));
  const out = await buildRecordTimeline(user, { kind: kind.data, id }, { ownerScope: scope, chatReader, offset: actOffset, emailOffset });
  return NextResponse.json(out);
}

const pinSchema = z.object({
  activityId: z.string().min(1).max(64),
  kind: kindSchema,
  id: z.string().min(1).max(64),
  pinned: z.boolean(),
});

/** Fijar en la ficha: una sola actividad fijada por registro, como en HubSpot. */
export async function POST(req: NextRequest) {
  const user = await getCurrentUser();
  if (!user) return unauthorized();
  const parsed = pinSchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return invalidBody(parsed.error);
  const { activityId, kind, id, pinned } = parsed.data;
  const scope = await sessionScope(user);
  if (!(await canSeeRecord(user.id, TABLES[kind as TimelineRecordKind], id, scope))) return notFound();
  if (!(await canSeeActivity(user.id, activityId, scope))) return notFound();
  if (!(await pinOnRecord(user.id, activityId, { kind, id }, pinned))) return notFound();
  return NextResponse.json({ ok: true });
}
