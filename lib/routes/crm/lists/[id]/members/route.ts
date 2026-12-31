import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { getCurrentUser } from '@/lib/session';
import { addListMembers, isCoreListEntity, LIST_ENTITY_TABLE, removeListMember } from '@/lib/crm';
import { visibleListEntity } from '@/lib/crm-list-access';
import { sessionFieldViewer } from '@/lib/crm-field-perms';
import { listMemberIds, listMembersFields } from '@/lib/crm-schema';
import { crmError, notFound, unauthorized } from '@/lib/crm-http';
import { canSeeOwnedRow, canSeeRecord, sessionScope, visibleIds } from '@/lib/crm-visibility';
import { bulkTargetFields, bulkTargetIds } from '@/lib/crm-bulk-target';
import { resolveRecordMatching } from '@/lib/crm-record-matching';
import { RECORD_MATCHING_CAP } from '@/components/crm/recordSelectionModel';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/**
 * Agregar: `recordIds` (o `contactIds`), o `matching` = todos los que coinciden con el
 * listado (la barra masiva con "Seleccionar todos en esta vista"; el server vuelve a evaluar la query).
 */
const addSchema = listMembersFields
  .extend({ matching: bulkTargetFields.matching })
  .refine((b) => !!(b.recordIds ?? b.contactIds ?? b.matching), { message: 'recordIds is required', path: ['recordIds'] });

/** Sacar uno: `recordId` (o `contactId`, el nombre de antes). */
const removeSchema = z
  .object({ recordId: z.string().min(1).max(64).optional(), contactId: z.string().min(1).max(64).optional() })
  .refine((b) => !!(b.recordId ?? b.contactId));

/**
 * Agrega registros a una lista estática: contactos, empresas, deals, tickets o
 * leads según el objeto de la lista, y solo los que la persona ve (los de otro objeto se ignoran).
 * Con `matching`, todos los que coinciden con el listado de ese objeto (hasta 1000).
 */
export async function POST(req: NextRequest, props: { params: Promise<{ id: string }> }) {
  const params = await props.params;
  const user = await getCurrentUser();
  if (!user) return unauthorized();

  const body: unknown = await req.json().catch(() => null);
  const parsed = addSchema.safeParse(body);
  if (!parsed.success) return crmError(400, 'invalid_input');

  const entity = await visibleListEntity(sessionFieldViewer(user), params.id);
  if (!entity) return notFound();
  let ids: string[];
  if (parsed.data.matching) {
    // "Todos los que coinciden" sale de la tabla del objeto de la lista: contactos, empresas y deals
    // por su bulk; tickets y leads con la misma lectura que "Exportar la vista".
    if (isCoreListEntity(entity)) {
      const target = await bulkTargetIds(user, entity, { matching: parsed.data.matching });
      if ('error' in target) return crmError(400, target.error);
      ids = target.ids;
    } else if (entity === 'tickets' || entity === 'leads') {
      const res = await resolveRecordMatching(user, entity, parsed.data.matching.query, RECORD_MATCHING_CAP);
      if ('error' in res) return crmError(400, res.error);
      // Ya vienen con el alcance de quien pide; se vuelve a mirar igual que con los ids sueltos.
      ids = await visibleIds(user.id, LIST_ENTITY_TABLE[entity], res.ids, await sessionScope(user));
    } else {
      return crmError(400, 'invalid_input');
    }
  } else {
    ids = await visibleIds(user.id, LIST_ENTITY_TABLE[entity], listMemberIds(parsed.data), await sessionScope(user));
  }
  const added = await addListMembers(user.id, params.id, ids);
  return NextResponse.json({ count: added });
}

export async function DELETE(req: NextRequest, props: { params: Promise<{ id: string }> }) {
  const params = await props.params;
  const user = await getCurrentUser();
  if (!user) return unauthorized();

  const body: unknown = await req.json().catch(() => null);
  const parsed = removeSchema.safeParse(body);
  if (!parsed.success) return crmError(400, 'invalid_input');
  const recordId = (parsed.data.recordId ?? parsed.data.contactId) as string;

  const entity = await visibleListEntity(sessionFieldViewer(user), params.id);
  if (!entity) return notFound();
  const table = LIST_ENTITY_TABLE[entity];
  const scope = await sessionScope(user);
  const visible =
    table === 'crm_tickets' || table === 'crm_leads' || table === 'crm_object_records'
      ? await canSeeOwnedRow(user.id, table, recordId, scope)
      : await canSeeRecord(user.id, table, recordId, scope);
  if (!visible) return notFound();
  if (!(await removeListMember(user.id, params.id, recordId))) return notFound();
  return new NextResponse(null, { status: 204 });
}
