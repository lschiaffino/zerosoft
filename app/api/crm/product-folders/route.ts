import { NextRequest, NextResponse } from 'next/server';
import { getCurrentUser, isWorkspaceAdmin } from '@/lib/session';
import {
  createProductFolder,
  deleteProductFolder,
  listProductFolders,
  renameProductFolder,
  type ProductFolderError,
} from '@/lib/crm-product-folders';
import { productFolderCreateSchema, productFolderRenameSchema } from '@/lib/crm-schema';
import { crmError, forbidden, invalidBody, notFound, unauthorized } from '@/lib/crm-http';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/**
 * Carpetas del catálogo de productos (lib/crm-product-folders.ts). Todos las
 * ven; crear, renombrar y borrar es del dueño y los admins, como el resto del
 * catálogo. Mover un producto: PATCH /api/crm/products/<id> con { folderId }.
 */

/** 409 para un nombre repetido; 400 para el resto (sin nombre, tope). */
function folderError(code: ProductFolderError) {
  if (code === 'not_found') return notFound();
  return crmError(code === 'folder_exists' ? 409 : 400, code);
}

export async function GET() {
  const user = await getCurrentUser();
  if (!user) return unauthorized();
  return NextResponse.json({ rows: await listProductFolders(user.id) });
}

/** Nueva carpeta: { name }. */
export async function POST(req: NextRequest) {
  const user = await getCurrentUser();
  if (!user) return unauthorized();
  if (!isWorkspaceAdmin(user)) return forbidden();
  const parsed = productFolderCreateSchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return invalidBody(parsed.error);
  const res = await createProductFolder(user.id, parsed.data.name);
  if (!res.ok) return folderError(res.error);
  return NextResponse.json(res.row, { status: 201 });
}

/** Renombra: { id, name }. */
export async function PATCH(req: NextRequest) {
  const user = await getCurrentUser();
  if (!user) return unauthorized();
  if (!isWorkspaceAdmin(user)) return forbidden();
  const parsed = productFolderRenameSchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return invalidBody(parsed.error);
  const res = await renameProductFolder(user.id, parsed.data.id, parsed.data.name);
  if (!res.ok) return folderError(res.error);
  return NextResponse.json(res.row);
}

/** Borra: ?id=. Sus productos quedan sin carpeta. */
export async function DELETE(req: NextRequest) {
  const user = await getCurrentUser();
  if (!user) return unauthorized();
  if (!isWorkspaceAdmin(user)) return forbidden();
  const id = req.nextUrl.searchParams.get('id');
  if (!id) return crmError(400, 'invalid_input');
  if (!(await deleteProductFolder(user.id, id))) return notFound();
  return new NextResponse(null, { status: 204 });
}
