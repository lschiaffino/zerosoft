import { NextRequest, NextResponse } from 'next/server';
import { requireApiUser, apiError } from '@/lib/api-auth';
import { addListMembers, LIST_ENTITY_TABLE, removeListMember } from '@/lib/crm';
import { visibleListEntity } from '@/lib/crm-list-access';
import { apiFieldViewer } from '@/lib/crm-field-perms';
import { listMemberIds, listMembersActionSchema } from '@/lib/crm-schema';
import { apiScope, visibleIds } from '@/lib/crm-visibility';
import { listKind } from '@/lib/crm-api-lists';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/**
 * Suma o saca registros de una lista estática ({ action, recordIds }, hasta
 * 1000; `contactIds` sigue andando): contactos, empresas o deals según el
 * objeto de la lista. Solo cuenta los que la key ve; los demás se ignoran sin
 * decir si existen. Una lista dinámica se arma sola con su filtro: 400
 * list_is_dynamic. Devuelve cuántos registros cambiaron.
 */
export async function POST(req: NextRequest, props: { params: Promise<{ id: string }> }) {
  const params = await props.params;
  const auth = await requireApiUser(req, 'crm:write');
  if ('res' in auth) return auth.res;
  const parsed = listMembersActionSchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return apiError(400, 'invalid_input', 'The body needs "recordIds" (1 to 1000 ids) and an optional "action" (add or remove).');
  const entity = await visibleListEntity(apiFieldViewer(auth), params.id);
  if (!entity) return apiError(404, 'not_found', 'List not found.');
  if ((await listKind(auth.user.id, params.id)) !== 'static') {
    return apiError(400, 'list_is_dynamic', 'A dynamic list takes its records from its filters.');
  }
  const ids = await visibleIds(auth.user.id, LIST_ENTITY_TABLE[entity], listMemberIds(parsed.data), await apiScope(auth));
  if (parsed.data.action === 'add') return NextResponse.json({ changed: await addListMembers(auth.user.id, params.id, ids) });
  let changed = 0;
  for (const id of ids) if (await removeListMember(auth.user.id, params.id, id)) changed++;
  return NextResponse.json({ changed });
}
