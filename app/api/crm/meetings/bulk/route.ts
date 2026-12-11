import { NextRequest, NextResponse } from 'next/server';
import { getCurrentUser } from '@/lib/session';
import { canSeeActivity, sessionScope } from '@/lib/crm-visibility';
import { deleteActivity, updateActivity, type ActivityInput } from '@/lib/crm';
import { getDb } from '@/lib/db';
import { meetingBulkSchema } from '@/lib/crm-schema';
import { catchRef, crmError, CrmRefError, invalidBody, unauthorized } from '@/lib/crm-http';
import { MEETING_OUTCOMES } from '@/lib/crm-meetings-shared';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/**
 * Reuniones en masa (CRM › Reuniones): borrar, o fijar el resultado o el
 * owner. Cada una pasa por la misma regla que editarla de a una: tiene que
 * ser una reunión del workspace que la persona ve. Las que no, cuentan como
 * `failed` sin decir por qué.
 */
export async function POST(req: NextRequest) {
  const user = await getCurrentUser();
  if (!user) return unauthorized();
  const parsed = meetingBulkSchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return invalidBody(parsed.error);
  const body = parsed.data;
  const scope = await sessionScope(user);

  let patch: ActivityInput = {};
  if (body.action === 'set_property') {
    if (body.field === 'outcome') {
      const v = body.value ?? '';
      if (v !== '' && !(MEETING_OUTCOMES as readonly string[]).includes(v)) return crmError(400, 'invalid_input');
      patch = { outcome: v };
    } else {
      patch = { ownerId: body.value };
    }
  }
  const actorEmail = user.actingUser?.email ?? user.email;
  const db = getDb();

  let count = 0;
  let failed = 0;
  for (const id of [...new Set(body.ids)]) {
    const row = await db.prepare("SELECT id FROM crm_activities WHERE id = ? AND user_id = ? AND type = 'meeting'").get(id, user.id);
    if (!row || !(await canSeeActivity(user.id, id, scope))) {
      failed++;
      continue;
    }
    if (body.action === 'delete') {
      if (await deleteActivity(user.id, id, actorEmail)) count++;
      else failed++;
      continue;
    }
    const updated = await catchRef(updateActivity(user.id, id, patch));
    if (updated instanceof CrmRefError) return crmError(400, updated.code);
    if (updated) count++;
    else failed++;
  }
  return NextResponse.json({ count, failed });
}
