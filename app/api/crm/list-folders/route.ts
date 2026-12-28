import { NextRequest, NextResponse } from 'next/server';
import { getCurrentUser } from '@/lib/session';
import { createFolder, deleteFolder, listFolders, updateFolder, type ListFolderError } from '@/lib/crm-list-folders';
import { listFolderCreateSchema, listFolderRenameSchema } from '@/lib/crm-schema';
import { crmError, invalidBody, notFound, unauthorized } from '@/lib/crm-http';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/**
 * Carpetas de las listas del CRM (lib/crm-list-folders.ts). Son del
 * workspace: cualquiera que usa Listas las ve, crea, renombra, anida y borra,
 * como las listas mismas. Mover listas: PATCH /api/crm/lists.
 */

/** 409 para un nombre repetido; 400 para el resto (sin nombre, tope, padre inválido o demasiado hondo). */
function folderError(code: ListFolderError) {
  if (code === 'not_found') return notFound();
  return crmError(code === 'folder_exists' ? 409 : 400, code);
}
export async function GET() {
  const user = await getCurrentUser();
  if (!user) return unauthorized();
  return NextResponse.json({ rows: await listFolders(user.id) });
}

/** Nueva carpeta: { name, parentId? } (parentId = subcarpeta de esa). */
export async function POST(req: NextRequest) {
  const user = await getCurrentUser();
  if (!user) return unauthorized();
  const parsed = listFolderCreateSchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return invalidBody(parsed.error);
  const res = await createFolder(user.id, parsed.data.name, parsed.data.parentId ?? null);
  if (!res.ok) return folderError(res.error);
  return NextResponse.json(res.row, { status: 201 });
}

/** Renombra y/o mueve: { id, name?, parentId? } (parentId null = al primer nivel; nunca dentro de sí misma ni de una subcarpeta suya). */
export async function PATCH(req: NextRequest) {
  const user = await getCurrentUser();
  if (!user) return unauthorized();
  const parsed = listFolderRenameSchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return invalidBody(parsed.error);
  const { id, name, parentId } = parsed.data;
  const res = await updateFolder(user.id, id, { name, parentId });
  if (!res.ok) return folderError(res.error);
  return NextResponse.json(res.row);
}

/** Borra: ?id=. Sus listas y subcarpetas pasan a la carpeta que la contenía (o a Sin carpeta y al primer nivel). */
export async function DELETE(req: NextRequest) {
  const user = await getCurrentUser();
  if (!user) return unauthorized();
  const id = req.nextUrl.searchParams.get('id');
  if (!id) return crmError(400, 'invalid_input');
  if (!(await deleteFolder(user.id, id))) return notFound();
  return new NextResponse(null, { status: 204 });
}
