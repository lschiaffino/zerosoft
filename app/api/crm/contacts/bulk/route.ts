import { NextRequest, NextResponse } from 'next/server';
import { sessionViewer, writableIds } from '@/lib/crm-record-access';
import { fieldAccessFor, sessionFieldViewer } from '@/lib/crm-field-perms';
import { z } from 'zod';
import { getCurrentUser, isWorkspaceAdmin, realUserId } from '@/lib/session';
import { setFollow, visibleFollowIds } from '@/lib/crm-follows';
import { bulkDeleteContacts, bulkUpdateContacts } from '@/lib/crm';
import { catchRef, CrmRefError, crmError, forbidden, unauthorized } from '@/lib/crm-http';
import { assertVisibleRefs, sessionScope } from '@/lib/crm-visibility';
import { bulkSetProperty } from '@/lib/crm-bulk';
import { lifecycleAllowedIds } from '@/lib/crm-object-rules';
import { BULK_TASKS_CAP, bulkCreateTasks, bulkTargetFields, bulkTargetIds, bulkTaskFields } from '@/lib/crm-bulk-target';
import { getUserTimeZone } from '@/lib/user-tz';
import { logBulkEdit, logCrmAudit } from '@/lib/crm-audit';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
// Una acción sobre todos los que coinciden (hasta 1.000) puede tardar.
export const maxDuration = 60;

const bulkSchema = z.object({
  action: z.enum(['set_lifecycle', 'set_property', 'delete', 'create_tasks', 'count', 'follow', 'unfollow']),
  /** Los elegidos en la página, o `matching`: todos los que coinciden con el listado (el server lo vuelve a evaluar). */
  ...bulkTargetFields,
  ...bulkTaskFields,
  /** set_property: clave de lib/crm-bulk-fields.ts (o custom:<name>). */
  field: z.string().min(1).max(80).optional(),
  value: z.union([z.string().max(500), z.number(), z.boolean(), z.null()]).optional(),
});

export async function POST(req: NextRequest) {
  const user = await getCurrentUser();
  if (!user) return unauthorized();

  const body: unknown = await req.json().catch(() => null);
  const parsed = bulkSchema.safeParse(body);
  if (!parsed.success) return crmError(400, 'invalid_input');

  const { action, value } = parsed.data;
  // Borrar en masa es solo para admins (antes de evaluar nada).
  if (action === 'delete' && !isWorkspaceAdmin(user)) return forbidden();
  const target = await bulkTargetIds(user, 'contacts', parsed.data);
  if ('error' in target) return crmError(400, target.error);
  const { ids } = target;
  // "Seleccionar todos los que coinciden": cuántos son, para confirmar antes de actuar.
  if (action === 'count') return NextResponse.json({ count: ids.length, total: target.total ?? ids.length });
  // Seguir o dejar de seguir (para los avisos de cada registro): solo los del workspace que la persona ve.
  if (action === 'follow' || action === 'unfollow') {
    const own = await visibleFollowIds(user.id, 'contact', ids, await sessionScope(user));
    return NextResponse.json({ count: await setFollow(user.id, realUserId(user), 'contact', own, action === 'follow') });
  }
  if (action === 'create_tasks') {
    if (!parsed.data.task) return crmError(400, 'invalid_input');
    if (ids.length > BULK_TASKS_CAP) return crmError(400, 'too_many_tasks');
    return NextResponse.json(await bulkCreateTasks(user, 'contacts', ids, parsed.data.task, await getUserTimeZone()));
  }
  if (action === 'set_property') {
    const field = parsed.data.field;
    if (!field || value === undefined) return crmError(400, 'invalid_input');
    // Permisos por campo: un campo de solo lectura u oculto no se edita en masa.
    if (field.startsWith('custom:')) {
      const { restricted } = await fieldAccessFor(sessionFieldViewer(user), 'contacts');
      if (restricted.has(field.slice(7))) return crmError(403, 'field_readonly');
    }
    // La empresa a vincular tiene que ser una que la persona ve (el mismo error que una que no existe).
    if (field === 'companyId' && typeof value === 'string' && value) {
      const hidden = await catchRef(assertVisibleRefs(user.id, { companyId: value }, await sessionScope(user)));
      if (hidden instanceof CrmRefError) return crmError(400, hidden.code);
    }
    // Las reglas del lifecycle las cumplen las personas sin rol de admin (los que no pueden cambiar cuentan como bloqueados).
    // Solo los que la persona puede editar (CRM › Ajustes › Acceso); el resto se cuenta como sin permiso.
    const editIds = await writableIds(sessionViewer(user), 'edit', 'crm_contacts', ids);
    const res = await bulkSetProperty(user.id, 'contact', editIds, field, value, user.actingUser?.email ?? user.email, null, { pipelineRules: !isWorkspaceAdmin(user) });
    if (!res.ok) return crmError(400, res.code);
    await logBulkEdit(user, 'contacts', field, res.count, req.headers);
    return NextResponse.json({ count: res.count, failed: res.failed, blocked: res.blocked, noAccess: ids.length - editIds.length });
  }
  if (action === 'set_lifecycle') {
    if (typeof value !== 'string' || !value) return crmError(400, 'invalid_input');
    // Una opción activa del workspace (lib/crm-property-options.ts): si no, 400 invalid_option.
    // Reglas del lifecycle (personas sin rol de admin): los que no pueden pasar a ese valor quedan como estaban.
    const editIds = await writableIds(sessionViewer(user), 'edit', 'crm_contacts', ids);
    const allowed = isWorkspaceAdmin(user) ? editIds : await lifecycleAllowedIds(user.id, 'contact', editIds, value);
    const count = await catchRef(bulkUpdateContacts(user.id, allowed, { lifecycleStage: value }));
    if (count instanceof CrmRefError) return crmError(400, count.code);
    await logBulkEdit(user, 'contacts', 'lifecycleStage', count, req.headers);
    return NextResponse.json({ count, blocked: editIds.length - allowed.length, noAccess: ids.length - editIds.length });
  }
  // Borrar en masa es solo para admins.
  if (!isWorkspaceAdmin(user)) return forbidden();
  const deleted = await bulkDeleteContacts(user.id, ids, user.actingUser?.email ?? user.email);
  await logCrmAudit(user, 'delete.bulk', { entity: 'contacts', count: deleted, headers: req.headers });
  return NextResponse.json({ count: deleted });
}
