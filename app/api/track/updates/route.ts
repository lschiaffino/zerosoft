import { NextRequest, NextResponse } from 'next/server';
import { planningContext } from '@/lib/track-planning-http';
import { listPulse, parsePulseTab } from '@/lib/track-pulse';
import { getPulseFeed } from '@/lib/track-pulse-feeds';
import { notFound, unauthorized } from '@/lib/track-http';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/**
 * Updates (Pulse de Linear): updates de projects e initiatives, ?tab=for_me|popular|all o ?feed=<id> (un feed propio
 * de la persona en este workspace; 404 si no es suyo o no existe) y ?before=<cursor>.
 */
export async function GET(req: NextRequest) {
  const ctx = await planningContext();
  if (!ctx) return unauthorized();
  const sp = req.nextUrl.searchParams;
  const tab = parsePulseTab(sp.get('tab'));
  const feedId = sp.get('feed');
  const feed = feedId ? await getPulseFeed(ctx.scope, ctx.actorId, feedId) : null;
  if (feedId && !feed) return notFound();
  const page = await listPulse(ctx.scope, ctx.actorId, { tab, feed, before: sp.get('before') });
  return NextResponse.json({ ...page, me: ctx.actorId });
}
