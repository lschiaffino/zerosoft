import { NextRequest, NextResponse } from 'next/server';
import { getCurrentUser, isWorkspaceAdmin } from '@/lib/session';
import { getObjectRules, setObjectRules } from '@/lib/crm-object-rules';
import { objectRulesSchema } from '@/lib/crm-schema';
import { forbidden, invalidBody, unauthorized } from '@/lib/crm-http';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** Reglas de etapas del pipeline de leads y del lifecycle (lib/crm-object-rules.ts). */
export async function GET() {
  const user = await getCurrentUser();
  if (!user) return unauthorized();
  const [lead, lifecycle] = await Promise.all([getObjectRules(user.id, 'lead'), getObjectRules(user.id, 'lifecycle')]);
  return NextResponse.json({ lead, lifecycle });
}

/** Cambia las reglas de un objeto: configuración compartida, solo owners y admins (como las de los pipelines de deals). */
export async function PATCH(req: NextRequest) {
  const user = await getCurrentUser();
  if (!user) return unauthorized();
  if (!isWorkspaceAdmin(user)) return forbidden();
  const parsed = objectRulesSchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return invalidBody(parsed.error);
  const { object, skipRule, backRule, createRule, editRule } = parsed.data;
  const rules = await setObjectRules(user.id, object, {
    ...(skipRule ? { skip: skipRule } : {}),
    ...(backRule ? { back: backRule } : {}),
    ...(createRule ? { create: createRule } : {}),
    ...(editRule ? { edit: editRule } : {}),
  });
  return NextResponse.json({ object, ...rules });
}
