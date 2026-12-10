import { NextRequest, NextResponse } from 'next/server';
import { getCurrentUser, isWorkspaceAdmin } from '@/lib/session';
import { sessionFieldViewer } from '@/lib/crm-field-perms';
import { conditionsForViewer, createCondition, deleteCondition, listConditions, updateCondition } from '@/lib/crm-property-conditions';
import { isConditionEntity } from '@/lib/crm-property-conditions-shared';
import { propertyConditionPatchSchema, propertyConditionSchema } from '@/lib/crm-schema';
import { crmError, forbidden, invalidBody, notFound, unauthorized } from '@/lib/crm-http';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/**
 * Lógica condicional de propiedades (lib/crm-property-conditions.ts).
 * GET ?entity=: las reglas del objeto que la persona puede usar (sin las de
 * propiedades que tiene ocultas). Owner/admin sin entidad: todas, con su id.
 */
export async function GET(req: NextRequest) {
  const user = await getCurrentUser();
  if (!user) return unauthorized();
  const entity = req.nextUrl.searchParams.get('entity');
  if (entity) {
    if (!isConditionEntity(entity)) return crmError(400, 'invalid_input');
    return NextResponse.json({ rows: await conditionsForViewer(sessionFieldViewer(user), entity) });
  }
  if (!isWorkspaceAdmin(user)) return forbidden();
  return NextResponse.json({ rows: await listConditions(user.id) });
}

/** Nueva regla (owner/admin). */
export async function POST(req: NextRequest) {
  const user = await getCurrentUser();
  if (!user) return unauthorized();
  if (!isWorkspaceAdmin(user)) return forbidden();
  const parsed = propertyConditionSchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return invalidBody(parsed.error);
  const res = await createCondition(user.id, parsed.data);
  if (!res.ok) return crmError(400, res.error);
  return NextResponse.json(res.row, { status: 201 });
}

/** Cambia una regla: { id, entity, controller, values, dependent, options } (owner/admin). */
export async function PATCH(req: NextRequest) {
  const user = await getCurrentUser();
  if (!user) return unauthorized();
  if (!isWorkspaceAdmin(user)) return forbidden();
  const parsed = propertyConditionPatchSchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return invalidBody(parsed.error);
  const { id, ...input } = parsed.data;
  const res = await updateCondition(user.id, id, input);
  if (!res.ok) return res.error === 'not_found' ? notFound() : crmError(400, res.error);
  return NextResponse.json(res.row);
}

/** Borra una regla: ?id= (owner/admin). */
export async function DELETE(req: NextRequest) {
  const user = await getCurrentUser();
  if (!user) return unauthorized();
  if (!isWorkspaceAdmin(user)) return forbidden();
  const id = req.nextUrl.searchParams.get('id');
  if (!id) return crmError(400, 'invalid_input');
  if (!(await deleteCondition(user.id, id))) return notFound();
  return new NextResponse(null, { status: 204 });
}
