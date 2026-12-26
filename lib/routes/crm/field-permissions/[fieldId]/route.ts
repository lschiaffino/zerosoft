import { NextRequest, NextResponse } from 'next/server';
import { getCurrentUser, isWorkspaceAdmin } from '@/lib/session';
import { listFieldPermissions, setFieldPermissions } from '@/lib/crm-field-perms';
import { fieldPermissionsSchema } from '@/lib/crm-schema';
import { forbidden, invalidBody, notFound, unauthorized } from '@/lib/crm-http';
import { auditEntity, logCrmAudit } from '@/lib/crm-audit';
import { getDb } from '@/lib/db';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** Reemplaza las reglas de un campo: [{ subject: 'role:member' | 'team:<id>', access: 'read' | 'hidden' }]. */
export async function PUT(req: NextRequest, props: { params: Promise<{ fieldId: string }> }) {
  const { fieldId } = await props.params;
  const user = await getCurrentUser();
  if (!user) return unauthorized();
  if (!isWorkspaceAdmin(user)) return forbidden();
  const parsed = fieldPermissionsSchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return invalidBody(parsed.error);
  if (!(await setFieldPermissions(user.id, fieldId, parsed.data.rules))) return notFound();
  const field = (await getDb().prepare('SELECT entity, label FROM crm_custom_fields WHERE id = ? AND user_id = ?').get(fieldId, user.id)) as
    | { entity: string; label: string }
    | undefined;
  await logCrmAudit(user, 'settings.field_permissions', { entity: auditEntity(field?.entity), target: field?.label ?? '', meta: { rules: parsed.data.rules.length }, headers: req.headers });
  const rows = (await listFieldPermissions(user.id)).filter((r) => r.field_id === fieldId);
  return NextResponse.json({ rows });
}
