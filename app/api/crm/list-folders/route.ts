import { NextRequest, NextResponse } from 'next/server';
import { getCurrentUser } from '@/lib/session';
import { createFolder, deleteFolder, listFolders, renameFolder } from '@/lib/crm-list-folders';
import { listFolderCreateSchema, listFolderRenameSchema } from '@/lib/crm-schema';
import { crmError, invalidBody, notFound, unauthorized } from '@/lib/crm-http';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/**
 * Carpetas de las listas del CRM (lib/crm-list-folders.ts). Son del
 * workspace: cualquiera que usa Listas las ve, crea, renombra y borra, como
 * las listas mismas. Mover listas: PATCH /api/crm/lists.
 */
export async function GET() {
  const user = await getCurrentUser();
  if (!user) return unauthorized();
  return NextResponse.json({ rows: await listFolders(user.id) });
}

/** Nueva carpeta: { name }. */
export async function POST(req: NextRequest) {
  const user = await getCurrentUser();
  if (!user) return unauthorized();
  const parsed = listFolderCreateSchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return invalidBody(parsed.error);
  const res = await createFolder(user.id, parsed.data.name);
  if (!res.ok) return crmError(res.error === 'folder_exists' ? 409 : 400, res.error);
  return NextResponse.json(res.row, { status: 201 });
}

/** Renombra: { id, name }. */
export async function PATCH(req: NextRequest) {
  const user = await getCurrentUser();
  if (!user) return unauthorized();
  const parsed = listFolderRenameSchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return invalidBody(parsed.error);
  const res = await renameFolder(user.id, parsed.data.id, parsed.data.name);
  if (!res.ok) return res.error === 'not_found' ? notFound() : crmError(res.error === 'folder_exists' ? 409 : 400, res.error);
  return NextResponse.json(res.row);
}

/** Borra: ?id=. Sus listas quedan sin carpeta. */
export async function DELETE(req: NextRequest) {
  const user = await getCurrentUser();
  if (!user) return unauthorized();
  const id = req.nextUrl.searchParams.get('id');
  if (!id) return crmError(400, 'invalid_input');
  if (!(await deleteFolder(user.id, id))) return notFound();
  return new NextResponse(null, { status: 204 });
}
