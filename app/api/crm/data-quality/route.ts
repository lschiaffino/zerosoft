import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { getCurrentUser, isWorkspaceAdmin, realUserId } from '@/lib/session';
import { applyFixes, DQ_ENTITIES, DQ_KINDS, DQ_TARGET_FIELD_RE, formattingIssues, propertyUsage } from '@/lib/crm-data-quality';
import { crmError, forbidden, limitAction, unauthorized } from '@/lib/crm-http';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
// Corregir todos escribe hasta 500 registros con su historial.
export const maxDuration = 60;

/** Problemas de contactos, empresas y deals (también en sus propiedades propias) y el uso de las propias. Solo admins. */
export async function GET() {
  const user = await getCurrentUser();
  if (!user) return unauthorized();
  if (!isWorkspaceAdmin(user)) return forbidden();
  const [issues, properties] = await Promise.all([formattingIssues(user.id), propertyUsage(user.id)]);
  return NextResponse.json({ issues, properties });
}

const fixSchema = z.union([
  z.object({
    targets: z
      .array(z.object({ entity: z.enum(DQ_ENTITIES), id: z.string().min(1).max(80), field: z.string().regex(DQ_TARGET_FIELD_RE) }))
      .min(1)
      .max(500),
  }),
  z.object({ kind: z.enum(DQ_KINDS) }),
]);

/**
 * Aplica la corrección sugerida a los campos pedidos (`targets`) o a todos los
 * de un tipo (`kind`, de a 500). La sugerencia sale del valor guardado.
 */
export async function POST(req: NextRequest) {
  const user = await getCurrentUser();
  if (!user) return unauthorized();
  if (!isWorkspaceAdmin(user)) return forbidden();
  const limited = await limitAction(realUserId(user), 'crm-data-quality-fix', 120, 3600);
  if (limited) return limited;
  const parsed = fixSchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return crmError(400, 'invalid_input');
  const res = await applyFixes(user.id, parsed.data, user.actingUser?.email ?? user.email);
  return NextResponse.json(res);
}
