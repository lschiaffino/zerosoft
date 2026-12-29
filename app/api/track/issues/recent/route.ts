import { NextRequest, NextResponse } from 'next/server';
import { getCurrentUser, realUserId } from '@/lib/session';
import { clearRecentViews, listRecentIssues, mergeRecentIds, recentIds, recordRecentView, storedRecentIds } from '@/lib/track-recent';
import { unauthorized } from '@/lib/track-http';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/**
 * Issues vistos hace poco (de la persona real, también cuando actúa en un workspace ajeno): los guardados para ella (desde cualquier dispositivo) y detrás los IDs que guarda
 * este navegador, resueltos a lo que la persona puede ver ahora.
 */
export async function GET(req: NextRequest) {
  const user = await getCurrentUser();
  if (!user) return unauthorized();
  const teamId = user.team?.id ?? null;
  const ids = mergeRecentIds(await storedRecentIds(teamId, user.id, realUserId(user)), recentIds(req.nextUrl.searchParams.get('ids')));
  return NextResponse.json({ rows: await listRecentIssues(teamId, user.id, ids) });
}

/** Anota un issue como visto ahora, al abrirlo. Body: { id }. */
export async function POST(req: NextRequest) {
  const user = await getCurrentUser();
  if (!user) return unauthorized();
  const body = (await req.json().catch(() => null)) as { id?: unknown } | null;
  const id = typeof body?.id === 'string' ? body.id : '';
  if (!(await recordRecentView(user.team?.id ?? null, user.id, realUserId(user), id))) return NextResponse.json({ error: 'not_found' }, { status: 404 });
  return NextResponse.json({ ok: true });
}

/** Borra la lista de vistos hace poco de la persona en este workspace. */
export async function DELETE() {
  const user = await getCurrentUser();
  if (!user) return unauthorized();
  await clearRecentViews(user.team?.id ?? null, user.id, realUserId(user));
  return NextResponse.json({ ok: true });
}
