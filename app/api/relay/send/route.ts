import { limitWrites } from '@/lib/write-limit';
import { relaySend, relayViewer } from '@/lib/relay/core';
import { rJson, relayActor } from '@/lib/relay/http';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/**
 * POST /api/relay/send: el playground. { from, to, body }, como POST /api/v1/groups/messages, con la sesión en vez
 * de una key. Corre el mismo relaySend y devuelve su estado y su cuerpo sin tocar, para mostrarlos tal cual.
 */
export async function POST(req: Request) {
  const a = await relayActor();
  if ('res' in a) return a.res;
  if (!a.actor.lines) return rJson({ error: 'forbidden' }, 403);
  const limited = await limitWrites('relay-send', a.actor.person, 20, 60);
  if (limited) return limited;
  const raw: unknown = await req.json().catch(() => null);
  const b = raw && typeof raw === 'object' && !Array.isArray(raw) ? (raw as Record<string, unknown>) : {};
  const res = await relaySend(await relayViewer(a.actor), a.actor.person, { from: b.from, to: b.to, body: b.body });
  return rJson({ status: res.status, response: res.json });
}
