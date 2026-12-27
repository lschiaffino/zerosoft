import { NextRequest, NextResponse } from 'next/server';
import { getCurrentUser } from '@/lib/session';
import { setActiveTeam } from '@/lib/teams';
import { ensureWorkspace, listMyWorkspaces, personalSpaceTarget } from '@/lib/workspace';
import { personalSpaceEnabled } from '@/lib/personal-space';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/**
 * GET ?id=: ¿ese workspace sigue siendo el activo de esta sesión y puede volver
 * a él? (La pestaña que se quedó atrás; components/app/WorkspaceGuard.tsx.)
 */
export async function GET(req: NextRequest) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: 'unauthorized' }, { status: 401 });
  const real = user.actingUser ?? user;
  const id = req.nextUrl.searchParams.get('id') ?? '';
  const active = (user.workspace?.id ?? null) === id;
  const own = await ensureWorkspace(real.id);
  if (id === own.id) {
    // Espacio personal oculto: no se vuelve a él (la pestaña va al inicio, que ya es el workspace).
    const hidden = !active && !(await personalSpaceEnabled()) && (await personalSpaceTarget(real.id, own)) !== null;
    return NextResponse.json({ active, member: !hidden, teamId: null });
  }
  const entry = (await listMyWorkspaces(real)).find((e) => e.teamId === id);
  return NextResponse.json({ active, member: Boolean(entry), teamId: entry?.teamId ?? null });
}

/**
 * Cambia el workspace activo: { teamId } o { teamId: null } para el propio. Con el espacio personal
 * oculto, null lleva al workspace de la persona (el último que usó) si es parte de alguno.
 */
export async function POST(req: NextRequest) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: 'unauthorized' }, { status: 401 });
  const realId = user.actingUser?.id ?? user.id;
  const body = (await req.json().catch(() => null)) as { teamId?: string | null } | null;
  let teamId = body?.teamId ?? null;
  // Espacio personal oculto (lib/personal-space.ts): "el propio" es el workspace de la persona.
  if (teamId === null && !(await personalSpaceEnabled())) teamId = (await personalSpaceTarget(realId, await ensureWorkspace(realId))) ?? null;
  const ok = await setActiveTeam(realId, teamId);
  if (!ok) return NextResponse.json({ error: 'not_a_member' }, { status: 403 });
  return NextResponse.json({ ok: true });
}
