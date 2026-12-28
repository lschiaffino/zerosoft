import { NextRequest, NextResponse } from 'next/server';
import { sessionViewer, writableIds } from '@/lib/crm-record-access';
import { getCurrentUser } from '@/lib/session';
import { sessionScope, visibleIds } from '@/lib/crm-visibility';
import { hiddenFieldsFor, redactRow, sessionFieldViewer } from '@/lib/crm-field-perms';
import { mergeDeals } from '@/lib/crm-deal-merge';
import { contactMergeSchema } from '@/lib/crm-schema';
import { crmError, invalidBody, notFound, unauthorized } from '@/lib/crm-http';
import { auditRecordName, logCrmAudit } from '@/lib/crm-audit';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** Fusiona dropId en keepId; el descartado queda en la papelera (restaurable). */
export async function POST(req: NextRequest) {
  const user = await getCurrentUser();
  if (!user) return unauthorized();

  const body: unknown = await req.json().catch(() => null);
  const parsed = contactMergeSchema.safeParse(body);
  if (!parsed.success) return invalidBody(parsed.error);

  const { keepId, dropId } = parsed.data;
  if (keepId === dropId) return crmError(400, 'invalid_input');
  // Combinar cambia los dos registros: hace falta poder editar ambos (CRM › Ajustes › Acceso).
  if ((await writableIds(sessionViewer(user), 'edit', 'crm_deals', [keepId, dropId])).length < 2) return crmError(403, 'edit_not_allowed');
  const scope = await sessionScope(user);
  if ((await visibleIds(user.id, 'crm_deals', [keepId, dropId], scope)).length < 2) return notFound();

  // Los nombres antes de fusionar: el que se descarta va a la papelera.
  const [keepName, dropName] = await Promise.all([auditRecordName(user.id, 'deal', keepId), auditRecordName(user.id, 'deal', dropId)]);
  const res = await mergeDeals(user.id, keepId, dropId, user.actingUser?.email ?? user.email);
  if (!res.ok) return res.reason === 'same' ? crmError(400, 'invalid_input') : notFound();
  await logCrmAudit(user, 'records.merged', { entity: 'deals', count: 2, target: keepName, meta: { dropped: dropName }, headers: req.headers });
  // La fusión junta los campos propios de los dos: sin los que la persona tiene ocultos.
  return NextResponse.json(redactRow(res.deal, await hiddenFieldsFor(sessionFieldViewer(user), 'deals')));
}
