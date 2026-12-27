import { NextRequest, NextResponse } from 'next/server';
import { getCurrentUser, isWorkspaceAdmin } from '@/lib/session';
import {
  deletePropertyGroup,
  listPropertyGroups,
  movePropertyGroup,
  PROPERTY_GROUP_ENTITIES,
  PropertyGroupError,
  renamePropertyGroup,
  type PropertyGroupEntity,
} from '@/lib/crm-property-groups';
import { propertyGroupDeleteSchema, propertyGroupPatchSchema } from '@/lib/crm-schema';
import { crmError, forbidden, invalidBody, unauthorized } from '@/lib/crm-http';
import { logCrmAudit } from '@/lib/crm-audit';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

function groupError(err: unknown): NextResponse {
  if (err instanceof PropertyGroupError) return crmError(err.code === 'group_not_found' ? 404 : 400, err.code);
  throw err;
}

/** Grupos de propiedades de un objeto, en el orden de sus tarjetas en la ficha (solo admins: los administran). */
export async function GET(req: NextRequest) {
  const user = await getCurrentUser();
  if (!user) return unauthorized();
  if (!isWorkspaceAdmin(user)) return forbidden();
  const entity = req.nextUrl.searchParams.get('entity') ?? '';
  if (!(PROPERTY_GROUP_ENTITIES as readonly string[]).includes(entity)) return crmError(400, 'invalid_input');
  return NextResponse.json({ groups: await listPropertyGroups(user.id, entity as PropertyGroupEntity) });
}

/** Renombra un grupo (si el nombre ya es de otro grupo, se juntan) o lo sube o baja un lugar. */
export async function PATCH(req: NextRequest) {
  const user = await getCurrentUser();
  if (!user) return unauthorized();
  if (!isWorkspaceAdmin(user)) return forbidden();
  const parsed = propertyGroupPatchSchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return invalidBody(parsed.error);
  const { entity, name, rename, move } = parsed.data;
  try {
    const groups = rename !== undefined
      ? await renamePropertyGroup(user.id, entity, name, rename)
      : await movePropertyGroup(user.id, entity, name, move!);
    await logCrmAudit(user, 'settings.property_group_updated', { entity, target: rename ?? name, meta: rename ? { from: name } : { move: move! }, headers: req.headers });
    return NextResponse.json({ groups });
  } catch (err) {
    return groupError(err);
  }
}

/** Borra un grupo: `moveTo` (otro grupo del objeto) recibe sus propiedades; sin él quedan sin grupo. */
export async function DELETE(req: NextRequest) {
  const user = await getCurrentUser();
  if (!user) return unauthorized();
  if (!isWorkspaceAdmin(user)) return forbidden();
  const sp = req.nextUrl.searchParams;
  const parsed = propertyGroupDeleteSchema.safeParse({ entity: sp.get('entity'), name: sp.get('name'), moveTo: sp.get('moveTo') ?? undefined });
  if (!parsed.success) return invalidBody(parsed.error);
  const { entity, name, moveTo } = parsed.data;
  try {
    const groups = await deletePropertyGroup(user.id, entity, name, moveTo ?? '');
    await logCrmAudit(user, 'settings.property_group_deleted', { entity, target: name, headers: req.headers });
    return NextResponse.json({ groups });
  } catch (err) {
    return groupError(err);
  }
}
