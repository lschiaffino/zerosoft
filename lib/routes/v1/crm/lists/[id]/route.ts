import { NextRequest, NextResponse } from 'next/server';
import { requireApiUser, apiError } from '@/lib/api-auth';
import { apiScope } from '@/lib/crm-visibility';
import { apiFieldViewer, redactRowsFor } from '@/lib/crm-field-perms';
import { deleteList, updateList } from '@/lib/crm';
import { canSeeList, hiddenContactFields, listForViewer, withoutHiddenRules } from '@/lib/crm-list-access';
import { folderExists } from '@/lib/crm-list-folders';
import { listUpdateSchema } from '@/lib/crm-schema';
import { cleanRow, zodErrorCode } from '@/lib/crm-http';
import { apiList } from '@/lib/crm-api-lists';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const notFound = () => apiError(404, 'not_found', 'List not found.');

/** La lista con sus contactos (los que la key ve; una dinámica trae hasta 500 y el conteo real). */
export async function GET(req: NextRequest, props: { params: Promise<{ id: string }> }) {
  const params = await props.params;
  const auth = await requireApiUser(req, 'crm:read');
  if ('res' in auth) return auth.res;
  const viewer = apiFieldViewer(auth);
  const detail = await listForViewer(viewer, params.id, await apiScope(auth));
  if (!detail) return notFound();
  const members = await redactRowsFor(viewer, 'contacts', detail.members);
  return NextResponse.json({ ...apiList(detail.list), memberCount: detail.memberCount, members: members.map(cleanRow) });
}

export async function PATCH(req: NextRequest, props: { params: Promise<{ id: string }> }) {
  const params = await props.params;
  const auth = await requireApiUser(req, 'crm:write');
  if ('res' in auth) return auth.res;

  const parsed = listUpdateSchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return apiError(400, zodErrorCode(parsed.error), 'The request body is not valid.');
  const viewer = apiFieldViewer(auth);
  if (!(await canSeeList(viewer, params.id))) return notFound();
  const filter = withoutHiddenRules(parsed.data.filter, await hiddenContactFields(viewer));
  if (parsed.data.folderId && !(await folderExists(auth.user.id, parsed.data.folderId))) {
    return apiError(400, 'folder_not_found', 'The folder does not exist.');
  }
  const list = await updateList(auth.user.id, params.id, { ...parsed.data, filter });
  if (!list) return notFound();
  return NextResponse.json(apiList(list));
}

export async function DELETE(req: NextRequest, props: { params: Promise<{ id: string }> }) {
  const params = await props.params;
  const auth = await requireApiUser(req, 'crm:write');
  if ('res' in auth) return auth.res;
  if (!(await canSeeList(apiFieldViewer(auth), params.id))) return notFound();
  if (!(await deleteList(auth.user.id, params.id))) return notFound();
  return new NextResponse(null, { status: 204 });
}
