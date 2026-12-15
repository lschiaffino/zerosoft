import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { requireApiUser, apiError } from '@/lib/api-auth';
import { addListMembers, removeListMember } from '@/lib/crm';
import { canSeeList } from '@/lib/crm-list-access';
import { apiFieldViewer } from '@/lib/crm-field-perms';
import { listMembersSchema } from '@/lib/crm-schema';
import { apiScope, visibleIds } from '@/lib/crm-visibility';
import { listKind } from '@/lib/crm-api-lists';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const bodySchema = listMembersSchema.extend({ action: z.enum(['add', 'remove']).default('add') });

/**
 * Suma o saca contactos de una lista estática ({ action, contactIds }, hasta
 * 1000). Solo cuenta los contactos que la key ve; los demás se ignoran sin
 * decir si existen. Una lista dinámica se arma sola con su filtro: 400
 * list_is_dynamic. Devuelve cuántos contactos cambiaron.
 */
export async function POST(req: NextRequest, props: { params: Promise<{ id: string }> }) {
  const params = await props.params;
  const auth = await requireApiUser(req, 'crm:write');
  if ('res' in auth) return auth.res;
  const parsed = bodySchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return apiError(400, 'invalid_input', 'The body needs "contactIds" (1 to 1000 ids) and an optional "action" (add or remove).');
  if (!(await canSeeList(apiFieldViewer(auth), params.id))) return apiError(404, 'not_found', 'List not found.');
  if ((await listKind(auth.user.id, params.id)) !== 'static') {
    return apiError(400, 'list_is_dynamic', 'A dynamic list takes its contacts from its filters.');
  }
  const ids = await visibleIds(auth.user.id, 'crm_contacts', parsed.data.contactIds, await apiScope(auth));
  if (parsed.data.action === 'add') return NextResponse.json({ changed: await addListMembers(auth.user.id, params.id, ids) });
  let changed = 0;
  for (const id of ids) if (await removeListMember(auth.user.id, params.id, id)) changed++;
  return NextResponse.json({ changed });
}
