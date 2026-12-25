import { NextRequest, NextResponse } from 'next/server';
import { getCurrentUser, isWorkspaceAdmin } from '@/lib/session';
import { setMemberVisibility } from '@/lib/crm-visibility';
import { getMemberAccess, setMemberWriteLevels, setObjectWriteLevels, WRITE_ENTITIES } from '@/lib/crm-record-access';
import { visibilitySchema } from '@/lib/crm-schema';
import { forbidden, invalidBody, unauthorized } from '@/lib/crm-http';
import { logCrmAudit } from '@/lib/crm-audit';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** Qué registros ven, editan y borran los members. */
export async function GET() {
  const user = await getCurrentUser();
  if (!user) return unauthorized();
  return NextResponse.json(await getMemberAccess(user.id));
}

/**
 * Qué registros ven, editan y borran los members (admins y owner siempre todo).
 * Cada campo es opcional: los que no vienen quedan como estaban. `objects` da
 * a contactos, empresas, deals, leads o tickets su propio nivel de edición y
 * borrado (null = el de todos).
 */
export async function PUT(req: NextRequest) {
  const user = await getCurrentUser();
  if (!user) return unauthorized();
  if (!isWorkspaceAdmin(user)) return forbidden();
  const body: unknown = await req.json().catch(() => null);
  const parsed = visibilitySchema.safeParse(body);
  if (!parsed.success) return invalidBody(parsed.error);
  const { visibility, edit, delete: del, objects } = parsed.data;
  if (visibility) await setMemberVisibility(user.id, visibility);
  for (const entity of WRITE_ENTITIES) {
    const patch = objects?.[entity];
    if (patch) await setObjectWriteLevels(user.id, entity, patch);
  }
  const access = await setMemberWriteLevels(user.id, { edit, delete: del });
  await logCrmAudit(user, 'settings.visibility', {
    meta: { visibility, edit, delete: del, objects: objects ? JSON.stringify(objects) : undefined },
    headers: req.headers,
  });
  return NextResponse.json(access);
}
