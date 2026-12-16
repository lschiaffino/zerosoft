import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { getCurrentUser } from '@/lib/session';
import { addListMembers, LIST_ENTITY_TABLE, removeListMember } from '@/lib/crm';
import { visibleListEntity } from '@/lib/crm-list-access';
import { sessionFieldViewer } from '@/lib/crm-field-perms';
import { listMemberIds, listMembersSchema } from '@/lib/crm-schema';
import { crmError, notFound, unauthorized } from '@/lib/crm-http';
import { canSeeRecord, sessionScope, visibleIds } from '@/lib/crm-visibility';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** Sacar uno: `recordId` (o `contactId`, el nombre de antes). */
const removeSchema = z
  .object({ recordId: z.string().min(1).max(64).optional(), contactId: z.string().min(1).max(64).optional() })
  .refine((b) => !!(b.recordId ?? b.contactId));

/**
 * Agrega registros a una lista estática: contactos, empresas o deals según el
 * objeto de la lista, y solo los que la persona ve (los de otro objeto se ignoran).
 */
export async function POST(req: NextRequest, props: { params: Promise<{ id: string }> }) {
  const params = await props.params;
  const user = await getCurrentUser();
  if (!user) return unauthorized();

  const body: unknown = await req.json().catch(() => null);
  const parsed = listMembersSchema.safeParse(body);
  if (!parsed.success) return crmError(400, 'invalid_input');

  const entity = await visibleListEntity(sessionFieldViewer(user), params.id);
  if (!entity) return notFound();
  const ids = await visibleIds(user.id, LIST_ENTITY_TABLE[entity], listMemberIds(parsed.data), await sessionScope(user));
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
  if (!(await canSeeRecord(user.id, LIST_ENTITY_TABLE[entity], recordId, await sessionScope(user)))) return notFound();
  if (!(await removeListMember(user.id, params.id, recordId))) return notFound();
  return new NextResponse(null, { status: 204 });
}
