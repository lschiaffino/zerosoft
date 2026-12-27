import { NextRequest, NextResponse } from 'next/server';
import { requireApiUser, apiError } from '@/lib/api-auth';
import { zodErrorCode } from '@/lib/crm-http';
import { apiScope, canSeeRecord } from '@/lib/crm-visibility';
import { APP_EVENT_OBJECTS, AppEventError, listAppEvents, upsertAppEvent } from '@/lib/crm-app-events';
import { timelineEventSchema } from '@/lib/crm-app-events-schema';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const TABLE = { contact: 'crm_contacts', company: 'crm_companies', deal: 'crm_deals' } as const;

/** Eventos de apps de un registro: ?objectType=contact&recordId=…, opcional &app=… y &limit= (1-200). */
export async function GET(req: NextRequest) {
  const auth = await requireApiUser(req, 'crm:read');
  if ('res' in auth) return auth.res;
  const sp = req.nextUrl.searchParams;
  const objectType = sp.get('objectType') ?? '';
  const recordId = sp.get('recordId') ?? '';
  if (!(APP_EVENT_OBJECTS as readonly string[]).includes(objectType) || !recordId) {
    return apiError(400, 'missing_record', 'Pass objectType (contact, company or deal) and recordId.');
  }
  const type = objectType as (typeof APP_EVENT_OBJECTS)[number];
  if (!(await canSeeRecord(auth.user.id, TABLE[type], recordId, await apiScope(auth)))) {
    return apiError(404, 'record_not_found', 'The record does not exist.');
  }
  const limit = Math.min(Math.max(Number(sp.get('limit') ?? '50') || 50, 1), 200);
  const events = await listAppEvents(auth.user.id, type, recordId, { limit, app: sp.get('app') || undefined });
  return NextResponse.json({ events });
}

/** Escribe un evento en el timeline; con externalId, mandarlo otra vez lo actualiza (200) en vez de duplicarlo (201). */
export async function POST(req: NextRequest) {
  const auth = await requireApiUser(req, 'crm:write');
  if ('res' in auth) return auth.res;
  const body: unknown = await req.json().catch(() => null);
  const parsed = timelineEventSchema.safeParse(body);
  if (!parsed.success) {
    const missing = parsed.error.issues.some((i) => i.message === 'missing_record');
    return missing
      ? apiError(400, 'missing_record', 'Pass recordId, or email for a contact.')
      : apiError(400, zodErrorCode(parsed.error), 'The request body is not valid.');
  }
  try {
    const { event, created } = await upsertAppEvent(auth.user.id, auth.personId, parsed.data, await apiScope(auth));
    return NextResponse.json(event, { status: created ? 201 : 200 });
  } catch (err) {
    if (err instanceof AppEventError) return apiError(404, 'record_not_found', 'The record does not exist.');
    throw err;
  }
}
