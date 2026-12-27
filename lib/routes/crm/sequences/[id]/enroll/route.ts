import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { getCurrentUser, realUserId } from '@/lib/session';
import { enrollContacts } from '@/lib/crm-sequences';
import { enrollSchema } from '@/lib/crm-email-schema';
import { crmError, invalidBody, limitAction, unauthorized } from '@/lib/crm-http';
import { sessionScope, visibleIds } from '@/lib/crm-visibility';
import { bulkTargetFields, bulkTargetIds } from '@/lib/crm-bulk-target';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** Tope de una inscripción (lib/crm-sequences.ts enrollContacts). */
const ENROLL_CAP = 500;

/**
 * `contactIds`, o `matching` = todos los contactos que coinciden con el listado (la barra
 * masiva con "Seleccionar todos en esta vista"): el server vuelve a evaluar la query.
 */
const schema = z.union([
  enrollSchema.omit({ senderId: true }),
  z.object({ matching: bulkTargetFields.matching.unwrap() }),
]);

/**
 * Inscribe contactos (detalle del contacto o acción masiva de la lista).
 * Los emails salen del Gmail de quien inscribe: sin Gmail conectado con
 * permiso de envío responde 400 gmail_not_connected. Los contactos que la
 * persona no ve con la visibilidad del CRM se saltean como not_found.
 * Con `matching`, hasta 500 contactos del listado; si coinciden más, 400
 * too_many_to_enroll y no inscribe a ninguno.
 */
export async function POST(req: NextRequest, props: { params: Promise<{ id: string }> }) {
  const { id } = await props.params;
  const user = await getCurrentUser();
  if (!user) return unauthorized();
  const limited = await limitAction(realUserId(user), 'enroll', 60, 3600);
  if (limited) return limited;
  const body: unknown = await req.json().catch(() => null);
  const parsed = schema.safeParse(body);
  if (!parsed.success) return invalidBody(parsed.error);
  let contactIds: string[];
  let visible: Set<string>;
  if ('matching' in parsed.data) {
    const target = await bulkTargetIds(user, 'contacts', { matching: parsed.data.matching });
    if ('error' in target) return crmError(400, target.error);
    if (target.ids.length > ENROLL_CAP) return crmError(400, 'too_many_to_enroll');
    contactIds = target.ids;
    visible = new Set(contactIds);
  } else {
    contactIds = [...new Set(parsed.data.contactIds)];
    visible = new Set(await visibleIds(user.id, 'crm_contacts', contactIds, await sessionScope(user)));
  }
  const res = await enrollContacts(user.id, {
    sequenceId: id,
    contactIds: contactIds.filter((c) => visible.has(c)),
    senderId: realUserId(user),
    enrolledBy: realUserId(user),
  });
  if (!res.ok) return crmError(res.error === 'not_found' ? 404 : 400, res.error);
  const hidden = contactIds.filter((c) => !visible.has(c)).map((contactId) => ({ contactId, reason: 'not_found' as const }));
  return NextResponse.json({ ...res, skipped: [...res.skipped, ...hidden] }, { status: 201 });
}
