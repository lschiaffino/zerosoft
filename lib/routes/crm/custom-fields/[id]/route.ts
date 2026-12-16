import { NextRequest, NextResponse } from 'next/server';
import { getCurrentUser, isWorkspaceAdmin } from '@/lib/session';
import { deleteCustomField, updateCustomField } from '@/lib/crm';
import { customFieldUpdateSchema } from '@/lib/crm-schema';
import { catchRef, crmError, CrmRefError, invalidBody, notFound, unauthorized } from '@/lib/crm-http';
import { fieldDefinitionAccess, sessionFieldViewer } from '@/lib/crm-field-perms';
import { prepareCalcField } from '@/lib/crm-calc';
import { getDb } from '@/lib/db';
import { fieldCurrency } from '@/lib/crm-custom-fields';
import { auditEntity, logCrmAudit } from '@/lib/crm-audit';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function PATCH(req: NextRequest, props: { params: Promise<{ id: string }> }) {
  const params = await props.params;
  const user = await getCurrentUser();
  if (!user) return unauthorized();

  const body: unknown = await req.json().catch(() => null);
  const parsed = customFieldUpdateSchema.safeParse(body);
  if (!parsed.success) return invalidBody(parsed.error);

  // La entidad de un campo no cambia (sus valores viven en los registros de esa entidad). El nombre de una calculada tampoco.
  const { entity: _entity, calc: spec, format, currency, ...rest } = parsed.data;
  let patch: Parameters<typeof updateCustomField>[2] = rest;
  // Valor único: regla de todo el workspace (y su error dice si hay duplicados): solo owner/admin.
  if (patch.isUnique !== undefined && !isWorkspaceAdmin(user)) return crmError(403, 'forbidden');
  // Un campo oculto para la persona no existe para ella; uno de solo lectura no se edita.
  const access = await fieldDefinitionAccess(sessionFieldViewer(user), params.id);
  if (access === null || access === 'hidden') return notFound();
  if (access === 'read') return crmError(403, 'forbidden');
  const current = (await getDb()
    .prepare('SELECT entity, name, calc, type, options FROM crm_custom_fields WHERE id = ? AND user_id = ?')
    .get(params.id, user.id)) as { entity: string; name: string; calc: string | null; type: string; options: string } | undefined;
  if (!current) return notFound();
  if (current.calc) {
    // Propiedad calculada: su tipo sale de la fórmula; cambiar la fórmula o el formato es de owner/admin.
    if (rest.type !== undefined || rest.options !== undefined || rest.name !== undefined || rest.isUnique) return crmError(400, 'invalid_input');
    if (spec !== undefined || format !== undefined || currency !== undefined) {
      if (!isWorkspaceAdmin(user)) return crmError(403, 'forbidden');
      const prepared = await catchRef(
        prepareCalcField(user.id, {
          entity: current.entity,
          name: current.name,
          spec: spec ?? current.calc,
          format: format ?? (current.type === 'currency' ? 'currency' : 'number'),
          currency: currency ?? fieldCurrency(current),
        }),
      );
      if (prepared instanceof CrmRefError) return crmError(400, prepared.code);
      patch = { ...rest, ...prepared };
    }
  } else if (spec !== undefined) {
    // Una propiedad común no pasa a calculada: sus valores escritos a mano se perderían.
    return crmError(400, 'invalid_input');
  }
  const field = await catchRef(updateCustomField(user.id, params.id, patch));
  if (field instanceof CrmRefError) return crmError(400, field.code);
  if (!field) return notFound();
  await logCrmAudit(user, 'settings.property_updated', { entity: auditEntity(current.entity), target: field.label, headers: req.headers });
  return NextResponse.json(field);
}

export async function DELETE(req: NextRequest, props: { params: Promise<{ id: string }> }) {
  const params = await props.params;
  const user = await getCurrentUser();
  if (!user) return unauthorized();
  // Borrar configuración compartida del workspace: solo owner/admin.
  if (!isWorkspaceAdmin(user)) return NextResponse.json({ error: 'forbidden' }, { status: 403 });
  const before = (await getDb().prepare('SELECT entity, label FROM crm_custom_fields WHERE id = ? AND user_id = ?').get(params.id, user.id)) as
    | { entity: string; label: string }
    | undefined;
  if (!(await deleteCustomField(user.id, params.id))) return notFound();
  await logCrmAudit(user, 'settings.property_deleted', { entity: auditEntity(before?.entity ?? null), target: before?.label ?? '', headers: req?.headers });
  return new NextResponse(null, { status: 204 });
}
