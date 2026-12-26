import { RELAY_DIRECTIONS, listRelayMessages, type RelayDirection } from '@/lib/relay/core';
import { rJson, relayActor } from '@/lib/relay/http';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** GET /api/relay/messages?number=&direction=all|out|in: los últimos mensajes de los números que la persona ve. */
export async function GET(req: Request) {
  const a = await relayActor();
  if ('res' in a) return a.res;
  const p = new URL(req.url).searchParams;
  const direction = (RELAY_DIRECTIONS as readonly string[]).includes(p.get('direction') ?? '') ? (p.get('direction') as RelayDirection) : 'all';
  const messages = await listRelayMessages(a.actor, { numberId: p.get('number') || undefined, direction });
  return rJson({ messages });
}
