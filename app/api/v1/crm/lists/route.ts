import { NextRequest, NextResponse } from 'next/server';
import { requireApiUser, apiError } from '@/lib/api-auth';
import { apiScope } from '@/lib/crm-visibility';
import { apiFieldViewer } from '@/lib/crm-field-perms';
import { createList, listObjectIdOf, type ListKey } from '@/lib/crm';
import { getObject } from '@/lib/crm-objects';
import { hiddenListFields, listsForViewer, withoutHiddenRules } from '@/lib/crm-list-access';
import { folderExists } from '@/lib/crm-list-folders';
import { listCreateSchema } from '@/lib/crm-schema';
import { zodErrorCode } from '@/lib/crm-http';
import { apiList } from '@/lib/crm-api-lists';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** Las listas de contactos, empresas y deals que la key ve, con cuántos registros visibles tiene cada una. */
export async function GET(req: NextRequest) {
  const auth = await requireApiUser(req, 'crm:read');
  if ('res' in auth) return auth.res;
  const lists = await listsForViewer(apiFieldViewer(auth), await apiScope(auth));
  return NextResponse.json({ lists: lists.map(apiList) });
}

export async function POST(req: NextRequest) {
  const auth = await requireApiUser(req, 'crm:write');
  if ('res' in auth) return auth.res;

  const parsed = listCreateSchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return apiError(400, zodErrorCode(parsed.error), 'The request body is not valid.');
  // El esquema ya validó la forma de `obj:<id>`.
  const key = (parsed.data.entity ?? 'contacts') as ListKey;
  // Una lista de un objeto propio (`obj:<id>`): el objeto tiene que ser del workspace.
  const objectId = listObjectIdOf({ entity: key });
  if (objectId && !(await getObject(auth.user.id, objectId))) return apiError(400, 'object_not_found', 'The custom object does not exist.');
  // Sin reglas sobre campos que la key tiene ocultos (no se adivinan valores con una lista).
  const filter = withoutHiddenRules(parsed.data.filter, await hiddenListFields(apiFieldViewer(auth), key));
  if (parsed.data.folderId && !(await folderExists(auth.user.id, parsed.data.folderId))) {
    return apiError(400, 'folder_not_found', 'The folder does not exist.');
  }
  const list = await createList(auth.user.id, { ...parsed.data, entity: key, filter });
  return NextResponse.json(apiList(list), { status: 201 });
}
