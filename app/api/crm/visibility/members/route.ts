import { NextRequest, NextResponse } from 'next/server';
import { getCurrentUser, isWorkspaceAdmin } from '@/lib/session';
import { memberAccessSchema } from '@/lib/crm-schema';
import { crmError, forbidden, invalidBody, unauthorized } from '@/lib/crm-http';
import { logCrmAudit } from '@/lib/crm-audit';
import { isWorkspacePerson } from '@/lib/crm-refs';
import { getDb } from '@/lib/db';
import {
  clearMemberAccessOverride,
  listMemberAccessOverrides,
  setMemberAccessOverride,
} from '@/lib/crm-member-access';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** Nombre (o email) de la persona para el registro de auditoría. */
async function personLabel(personId: string): Promise<string> {
  const row = (await getDb().prepare('SELECT name, email FROM users WHERE id = ?').get(personId)) as
    | { name: string | null; email: string | null }
    | undefined;
  return row?.name?.trim() || row?.email || personId;
}

/** Excepciones por persona a qué ven, editan y borran los members (solo admins). */
export async function GET() {
  const user = await getCurrentUser();
  if (!user) return unauthorized();
  if (!isWorkspaceAdmin(user)) return forbidden();
  return NextResponse.json({ overrides: await listMemberAccessOverrides(user.id) });
}

/**
 * Cambia la excepción de una persona del workspace: los niveles que vienen se
 * guardan (null = el de todos los members), los que no quedan como estaban.
 * Devuelve la excepción que quedó (null si volvió a la de todos).
 */
export async function PUT(req: NextRequest) {
  const user = await getCurrentUser();
  if (!user) return unauthorized();
  if (!isWorkspaceAdmin(user)) return forbidden();
  const body: unknown = await req.json().catch(() => null);
  const parsed = memberAccessSchema.safeParse(body);
  if (!parsed.success) return invalidBody(parsed.error);
  const { personId, ...patch } = parsed.data;
  // El dueño del workspace ve y hace todo: no tiene excepción.
  if (personId === user.id || !(await isWorkspacePerson(user.id, personId))) return crmError(400, 'invalid_person');
  const override = await setMemberAccessOverride(user.id, personId, patch);
  await logCrmAudit(user, 'settings.member_access', {
    target: await personLabel(personId),
    meta: {
      person: personId,
      // 'view' y no 'visibility': el detalle del registro de auditoría lee visibility como el nivel de todos.
      view: patch.visibility === undefined ? undefined : (patch.visibility ?? 'default'),
      edit: patch.edit === undefined ? undefined : (patch.edit ?? 'default'),
      delete: patch.delete === undefined ? undefined : (patch.delete ?? 'default'),
    },
    headers: req.headers,
  });
  return NextResponse.json({ override });
}

/** Quita la excepción de una persona (?personId=): vuelve a los niveles de todos los members. */
export async function DELETE(req: NextRequest) {
  const user = await getCurrentUser();
  if (!user) return unauthorized();
  if (!isWorkspaceAdmin(user)) return forbidden();
  const personId = req.nextUrl.searchParams.get('personId') ?? '';
  if (!personId) return crmError(400, 'invalid_person');
  const removed = await clearMemberAccessOverride(user.id, personId);
  if (removed) {
    await logCrmAudit(user, 'settings.member_access', { target: await personLabel(personId), meta: { person: personId, reset: true }, headers: req.headers });
  }
  return NextResponse.json({ ok: true, removed });
}
