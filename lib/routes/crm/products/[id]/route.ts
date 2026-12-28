import { NextRequest, NextResponse } from 'next/server';
import { getCurrentUser, isWorkspaceAdmin } from '@/lib/session';
import { deleteProduct, getProduct, updateProduct } from '@/lib/crm-products';
import { productUpdateSchema } from '@/lib/crm-schema';
import { CrmRefError, catchRef, crmError, forbidden, invalidBody, notFound, unauthorized } from '@/lib/crm-http';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

type Ctx = { params: Promise<{ id: string }> };

export async function GET(_req: NextRequest, props: Ctx) {
  const { id } = await props.params;
  const user = await getCurrentUser();
  if (!user) return unauthorized();
  const product = await getProduct(user.id, id);
  if (!product) return notFound();
  return NextResponse.json(product);
}

/** Editar, archivar o borrar un producto del catálogo compartido: solo el dueño y los admins. */
export async function PATCH(req: NextRequest, props: Ctx) {
  const { id } = await props.params;
  const user = await getCurrentUser();
  if (!user) return unauthorized();
  if (!isWorkspaceAdmin(user)) return forbidden();
  const body: unknown = await req.json().catch(() => null);
  const parsed = productUpdateSchema.safeParse(body);
  if (!parsed.success) return invalidBody(parsed.error);
  const product = await catchRef(updateProduct(user.id, id, parsed.data));
  if (product instanceof CrmRefError) return crmError(400, product.code);
  if (!product) return notFound();
  return NextResponse.json(product);
}

export async function DELETE(_req: NextRequest, props: Ctx) {
  const { id } = await props.params;
  const user = await getCurrentUser();
  if (!user) return unauthorized();
  if (!isWorkspaceAdmin(user)) return forbidden();
  if (!(await deleteProduct(user.id, id, user.actingUser?.email ?? user.email))) return notFound();
  return new NextResponse(null, { status: 204 });
}
