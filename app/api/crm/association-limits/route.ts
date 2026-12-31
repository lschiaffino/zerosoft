import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { getCurrentUser, isWorkspaceAdmin } from '@/lib/session';
import { catchRef, crmError, CrmRefError, invalidBody, unauthorized } from '@/lib/crm-http';
import { ASSOC_LIMIT_MAX, ASSOC_LIMIT_OBJECTS, type AssocLimitSide } from '@/lib/crm-assoc-limits-shared';
import { listAssocLimits, setAssocLimit } from '@/lib/crm-assoc-limits';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** Un objeto de fábrica o un objeto propio como `obj:<id>`. */
const side = z.union([z.enum(ASSOC_LIMIT_OBJECTS), z.string().regex(/^obj:[A-Za-z0-9-]{1,64}$/)]);

const putSchema = z.object({
  from: side,
  to: side,
  /** Hasta cuántos registros de `to` por registro de `from`; 0 saca el límite. */
  max: z.number().int().min(0).max(ASSOC_LIMIT_MAX),
});

/**
 * Límites de asociaciones por par de objetos (como en HubSpot): GET → { rows: [{ from, to, max }] } con los puestos.
 * Todos los ven (la ficha los respeta al asociar).
 */
export async function GET() {
  const user = await getCurrentUser();
  if (!user) return unauthorized();
  return NextResponse.json({ rows: await listAssocLimits(user.id) });
}

/** PUT { from, to, max } pone el límite de una dirección (max: 0 lo saca); un objeto propio va como `obj:<id>`. Solo owner y admins. */
export async function PUT(req: NextRequest) {
  const user = await getCurrentUser();
  if (!user) return unauthorized();
  if (!isWorkspaceAdmin(user)) return crmError(403, 'forbidden');
  const parsed = putSchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return invalidBody(parsed.error);
  // Un par sin asociaciones entre sí (deal → ticket, por ejemplo) o con un objeto propio que no existe no tiene
  // límite: setAssocLimit lo rechaza con invalid_association.
  const res = await catchRef(setAssocLimit(user.id, parsed.data.from as AssocLimitSide, parsed.data.to as AssocLimitSide, parsed.data.max || null));
  if (res instanceof CrmRefError) return crmError(400, res.code);
  return NextResponse.json({ rows: await listAssocLimits(user.id) });
}
