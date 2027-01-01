import { NextRequest, NextResponse } from 'next/server';
import { getCurrentUser } from '@/lib/session';
import { sessionScope } from '@/lib/crm-visibility';
import { sessionFieldViewer } from '@/lib/crm-field-perms';
import { createList, listObjectIdOf, type ListKey } from '@/lib/crm';
import { getObject } from '@/lib/crm-objects';
import { hiddenListFields, listsForViewer, visibleListIds, withoutHiddenRules } from '@/lib/crm-list-access';
import { folderExists, moveListsToFolder } from '@/lib/crm-list-folders';
import { listCreateSchema, listMoveSchema } from '@/lib/crm-schema';
import { crmError, invalidBody, unauthorized } from '@/lib/crm-http';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** Las listas que la persona ve, con los conteos de lo que ve (lib/crm-list-access.ts). */
export async function GET() {
  const user = await getCurrentUser();
  if (!user) return unauthorized();
  return NextResponse.json({ rows: await listsForViewer(sessionFieldViewer(user), await sessionScope(user)) });
}

export async function POST(req: NextRequest) {
  const user = await getCurrentUser();
  if (!user) return unauthorized();

  const body: unknown = await req.json().catch(() => null);
  const parsed = listCreateSchema.safeParse(body);
  if (!parsed.success) return invalidBody(parsed.error);

  // El esquema ya validó la forma de `obj:<id>`.
  const key = (parsed.data.entity ?? 'contacts') as ListKey;
  // Una lista de un objeto propio: el objeto tiene que ser del workspace.
  const objectId = listObjectIdOf({ entity: key });
  if (objectId && !(await getObject(user.id, objectId))) return crmError(400, 'object_not_found');
  // Sin reglas sobre campos que la persona tiene ocultos (no se adivinan valores con una lista).
  const filter = withoutHiddenRules(parsed.data.filter, await hiddenListFields(sessionFieldViewer(user), key));
  if (parsed.data.folderId && !(await folderExists(user.id, parsed.data.folderId))) return crmError(400, 'folder_not_found');
  const list = await createList(user.id, { ...parsed.data, entity: key, filter });
  return NextResponse.json(list, { status: 201 });
}

/**
 * Mueve varias listas a una carpeta: { ids, folderId } (folderId null = sin
 * carpeta). Solo toca las listas que la persona ve; devuelve cuántas movió.
 */
export async function PATCH(req: NextRequest) {
  const user = await getCurrentUser();
  if (!user) return unauthorized();
  const parsed = listMoveSchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return invalidBody(parsed.error);
  const ids = await visibleListIds(sessionFieldViewer(user), parsed.data.ids);
  const moved = await moveListsToFolder(user.id, ids, parsed.data.folderId);
  if (moved === null) return crmError(400, 'folder_not_found');
  return NextResponse.json({ moved });
}
