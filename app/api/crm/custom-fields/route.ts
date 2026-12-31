import { NextRequest, NextResponse } from 'next/server';
import { getCurrentUser, isWorkspaceAdmin } from '@/lib/session';
import { createCustomField } from '@/lib/crm';
import { customFieldCreateSchema } from '@/lib/crm-schema';
import { catchRef, crmError, CrmRefError, invalidBody, unauthorized } from '@/lib/crm-http';
import { getObject } from '@/lib/crm-objects';
import { fieldAccessFor, sessionFieldViewer, visibleFieldDefinitions } from '@/lib/crm-field-perms';
import { prepareCalcField } from '@/lib/crm-calc';
import { auditEntity, logCrmAudit } from '@/lib/crm-audit';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const ENTITIES = ['contacts', 'companies', 'deals', 'leads', 'tickets'] as const;

/** ¿La entidad existe en el workspace? (las fijas siempre; `obj:<id>` si el objeto es suyo). */
async function entityExists(workspaceId: string, entity: string): Promise<boolean> {
  if ((ENTITIES as readonly string[]).includes(entity)) return true;
  const m = /^obj:([A-Za-z0-9-]{1,64})$/.exec(entity);
  return !!m && !!(await getObject(workspaceId, m[1]));
}

export async function GET(req: NextRequest) {
  const user = await getCurrentUser();
  if (!user) return unauthorized();

  const entity = req.nextUrl.searchParams.get('entity');
  if (entity && !(await entityExists(user.id, entity))) {
    return crmError(400, 'invalid_input');
  }
  // Con entidad: sin los campos que la persona tiene ocultos (permisos por campo).
  if (entity) {
    const { visible } = await fieldAccessFor(sessionFieldViewer(user), entity);
    return NextResponse.json({ rows: visible });
  }
  // Sin entidad: todas las definiciones que la persona puede ver (owner/admin, todas).
  return NextResponse.json({ rows: await visibleFieldDefinitions(sessionFieldViewer(user)) });
}

export async function POST(req: NextRequest) {
  const user = await getCurrentUser();
  if (!user) return unauthorized();

  const body: unknown = await req.json().catch(() => null);
  const parsed = customFieldCreateSchema.safeParse(body);
  if (!parsed.success) return invalidBody(parsed.error);

  if (!(await entityExists(user.id, parsed.data.entity))) return crmError(400, 'invalid_input');
  // Valor único: regla de todo el workspace (y su error dice si hay duplicados): solo owner/admin.
  if (parsed.data.isUnique && !isWorkspaceAdmin(user)) return crmError(403, 'forbidden');
  const { calc: spec, format, currency, ...data } = parsed.data;
  let input: Parameters<typeof createCustomField>[1] = data;
  if (spec !== undefined) {
    // Propiedad de cálculo o rollup: configuración de todo el workspace, solo owner/admin.
    if (!isWorkspaceAdmin(user)) return crmError(403, 'forbidden');
    const prepared = await catchRef(prepareCalcField(user.id, { entity: data.entity, name: data.name, spec, format, currency }));
    if (prepared instanceof CrmRefError) return crmError(400, prepared.code);
    input = { ...data, ...prepared, isUnique: false };
  }
  const field = await catchRef(createCustomField(user.id, input));
  if (field instanceof CrmRefError) return crmError(400, field.code);
  await logCrmAudit(user, 'settings.property_created', { entity: auditEntity(parsed.data.entity), target: field.label, headers: req.headers });
  return NextResponse.json(field, { status: 201 });
}
