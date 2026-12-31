import { NextRequest, NextResponse } from 'next/server';
import { getCurrentUser, realUserId } from '@/lib/session';
import { clearRecentViews, listRecentIssues, mergeRecentIds, recentIds, recordRecentViews, storedRecentIds } from '@/lib/track-recent';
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

/** Anota una tanda de issues vistos, el más reciente primero. Body: { ids: string[] } (o { id } para uno). */
export async function POST(req: NextRequest) {
  const user = await getCurrentUser();
  if (!user) return unauthorized();
  const body = (await req.json().catch(() => null)) as { id?: unknown; ids?: unknown } | null;
  const ids = Array.isArray(body?.ids) ? body.ids : [body?.id];
  if (!(await recordRecentViews(user.team?.id ?? null, user.id, realUserId(user), ids))) return NextResponse.json({ error: 'not_found' }, { status: 404 });
  return NextResponse.json({ ok: true });
}

/** Borra la lista de vistos hace poco de la persona en este workspace. */
export async function DELETE() {
  const user = await getCurrentUser();
  if (!user) return unauthorized();
  await clearRecentViews(user.team?.id ?? null, user.id, realUserId(user));
  return NextResponse.json({ ok: true });
}
