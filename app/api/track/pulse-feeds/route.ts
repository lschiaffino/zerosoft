import { NextRequest, NextResponse } from 'next/server';
import { planningContext } from '@/lib/track-planning-http';
import { invalidBody, trackError, unauthorized } from '@/lib/track-http';
import { limitWrites } from '@/lib/write-limit';
import { planningClosed } from '@/lib/track-plans';
import { createPulseFeed, listPulseFeeds, pulseFeedOptions, pulseFeedSchema } from '@/lib/track-pulse-feeds';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const NO_STORE = { 'cache-control': 'private, no-store' };

/**
 * Feeds propios de Track › Updates (los custom feeds del Pulse de Linear) de la persona en el workspace activo.
 * `?options=1` suma los equipos, projects e iniciativas que puede elegir.
 */
export async function GET(req: NextRequest) {
  const ctx = await planningContext();
  if (!ctx) return unauthorized();
  if (await planningClosed(ctx.scope)) return NextResponse.json({ feeds: [] }, { headers: NO_STORE });
  const feeds = await listPulseFeeds(ctx.scope, ctx.actorId);
  if (req.nextUrl.searchParams.get('options') !== '1') return NextResponse.json({ feeds }, { headers: NO_STORE });
  return NextResponse.json({ feeds, options: await pulseFeedOptions(ctx.scope, ctx.actorId) }, { headers: NO_STORE });
}

/** Alta: { name, teams?, plans?, initiatives? } con al menos uno que la persona vea en el workspace. */
export async function POST(req: Request) {
  const ctx = await planningContext();
  if (!ctx) return unauthorized();
  if (await planningClosed(ctx.scope)) return trackError(403, 'forbidden');
  const limited = await limitWrites('track', ctx.actorId);
  if (limited) return limited;
  const parsed = pulseFeedSchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return invalidBody(parsed.error);
  const res = await createPulseFeed(ctx.scope, ctx.actorId, parsed.data);
  if (!res.ok) return trackError(res.error === 'too_many' ? 409 : 400, res.error);
  return NextResponse.json({ feed: res.feed }, { status: 201, headers: NO_STORE });
}
