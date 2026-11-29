import { NextRequest, NextResponse } from 'next/server';
import { getCurrentUser, isWorkspaceAdmin } from '@/lib/session';
import { listPropertyLabels, PropertyLabelError, setPropertyLabel } from '@/lib/crm-property-labels';
import { propertyLabelSchema } from '@/lib/crm-schema';
import { crmError, forbidden, invalidBody, unauthorized } from '@/lib/crm-http';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** Nombres propios de las propiedades de fábrica del workspace (cualquier persona del CRM los lee). */
export async function GET() {
  const user = await getCurrentUser();
  if (!user) return unauthorized();
  return NextResponse.json({ labels: await listPropertyLabels(user.id) });
}

/**
 * Renombrar una propiedad de fábrica (solo owner y admins), como "Edit
 * property" de HubSpot: `label` vacío vuelve al nombre de siempre. Devuelve
 * todos los nombres propios del workspace.
 */
export async function POST(req: NextRequest) {
  const user = await getCurrentUser();
  if (!user) return unauthorized();
  if (!isWorkspaceAdmin(user)) return forbidden();
  const parsed = propertyLabelSchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return invalidBody(parsed.error);
  try {
    const labels = await setPropertyLabel(user.id, parsed.data.entity, parsed.data.property, parsed.data.label);
    return NextResponse.json({ labels });
  } catch (e) {
    if (e instanceof PropertyLabelError) return crmError(e.code === 'not_found' ? 404 : 400, e.code);
    throw e;
  }
}
