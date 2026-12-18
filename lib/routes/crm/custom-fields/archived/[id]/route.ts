import { NextRequest, NextResponse } from 'next/server';
import { getCurrentUser, isWorkspaceAdmin } from '@/lib/session';
import { crmError, notFound, unauthorized } from '@/lib/crm-http';
import { purgeArchivedField, restoreArchivedField } from '@/lib/crm-property-archive';
import { auditEntity, logCrmAudit } from '@/lib/crm-audit';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** Restaura una propiedad archivada (con sus valores, permisos y reglas). Solo owner/admin. */
export async function POST(req: NextRequest, props: { params: Promise<{ id: string }> }) {
  const params = await props.params;
  const user = await getCurrentUser();
  if (!user) return unauthorized();
  if (!isWorkspaceAdmin(user)) return crmError(403, 'forbidden');
  const res = await restoreArchivedField(user.id, params.id);
  if (!res.ok) return res.code === 'not_found' ? notFound() : crmError(409, res.code);
  await logCrmAudit(user, 'settings.property_restored', { entity: auditEntity(res.field.entity), target: res.field.label, headers: req.headers });
  return NextResponse.json(res.field);
}

/** Borra para siempre una propiedad archivada. Solo owner/admin. */
export async function DELETE(req: NextRequest, props: { params: Promise<{ id: string }> }) {
  const params = await props.params;
  const user = await getCurrentUser();
  if (!user) return unauthorized();
  if (!isWorkspaceAdmin(user)) return crmError(403, 'forbidden');
  const row = await purgeArchivedField(user.id, params.id);
  if (!row) return notFound();
  await logCrmAudit(user, 'settings.property_deleted', { entity: auditEntity(row.entity), target: row.label, headers: req.headers });
  return new NextResponse(null, { status: 204 });
}
