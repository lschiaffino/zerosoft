import { NextRequest, NextResponse } from 'next/server';
import { getCurrentUser, isWorkspaceAdmin } from '@/lib/session';
import { crmError, notFound, unauthorized } from '@/lib/crm-http';
import { archiveCustomField } from '@/lib/crm-property-archive';
import { auditEntity, logCrmAudit } from '@/lib/crm-audit';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** Archiva una propiedad: sale de fichas, tablas y formularios, con sus valores guardados. Solo owner/admin. */
export async function POST(req: NextRequest, props: { params: Promise<{ id: string }> }) {
  const params = await props.params;
  const user = await getCurrentUser();
  if (!user) return unauthorized();
  if (!isWorkspaceAdmin(user)) return crmError(403, 'forbidden');
  const field = await archiveCustomField(user.id, params.id, user.actingUser?.id ?? user.id);
  if (!field) return notFound();
  await logCrmAudit(user, 'settings.property_archived', { entity: auditEntity(field.entity), target: field.label, headers: req.headers });
  return NextResponse.json({ id: field.id });
}
