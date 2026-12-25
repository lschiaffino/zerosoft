import { NextRequest, NextResponse } from 'next/server';
import { getCurrentUser } from '@/lib/session';
import { listRecentIssues, recentIds } from '@/lib/track-recent';
import { unauthorized } from '@/lib/track-http';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** Issues vistos hace poco: resuelve los IDs que guarda el navegador a lo que la persona puede ver ahora. */
export async function GET(req: NextRequest) {
  const user = await getCurrentUser();
  if (!user) return unauthorized();
  const ids = recentIds(req.nextUrl.searchParams.get('ids'));
  return NextResponse.json({ rows: await listRecentIssues(user.team?.id ?? null, user.id, ids) });
}
