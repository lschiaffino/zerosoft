import { NextResponse } from 'next/server';
import { setSubscription } from '@/lib/board';
import { verifyUnsubscribeToken } from '@/lib/board-notify';
import { getRoadmapItem } from '@/lib/roadmap';
import { absoluteItemUrl, siteUrl } from '@/lib/board-urls';
import { isPublishedItem, requestPath } from '@/lib/my-requests';
import { limitByIp } from '@/lib/rate-limit';

export const dynamic = 'force-dynamic';

/** Link del email: desuscribe sin sesión (token HMAC) y vuelve al ítem. */
export async function GET(req: Request) {
  const url = new URL(req.url);
  const itemId = url.searchParams.get('i') ?? '';
  const userId = url.searchParams.get('u') ?? '';
  const token = url.searchParams.get('t') ?? '';
  if (!itemId || !userId || !verifyUnsubscribeToken(itemId, userId, token)) {
    // El límite por IP cuenta solo los tokens que no sirven (uno válido se puede repetir sin daño).
    return (await limitByIp(req, 'board-unsub', 30, 600)) ?? NextResponse.json({ error: 'invalid_token' }, { status: 400 });
  }
  const item = await getRoadmapItem(itemId);
  if (!item) return NextResponse.json({ error: 'not_found' }, { status: 404 });
  await setSubscription(itemId, userId, false);
  // Un pedido privado no tiene página pública: vuelve a la página del pedido (pide sesión).
  if (!isPublishedItem(item)) return NextResponse.redirect(`${siteUrl()}/en${requestPath(item.id)}?unsubscribed=1`, 303);
  return NextResponse.redirect(`${absoluteItemUrl('en', item.id, item.title)}?unsubscribed=1`, 303);
}
