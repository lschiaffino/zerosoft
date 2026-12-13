import { iJson, parseBody, withOwner } from '@/lib/inbox/http';
import { limitByIp } from '@/lib/rate-limit';
import { subscriptionOpSchema } from '@/lib/inbox/schemas';
import { blockSender, listSubscriptions, unblockSender } from '@/lib/inbox/subscriptions';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** Las suscripciones de correo de la dueña (boletines y listas) con la baja pedida y los bloqueos (lib/inbox/subscriptions.ts). */
export async function GET() {
  return withOwner(async (owner) => iJson({ subscriptions: await listSubscriptions(owner) }));
}

/** Bloquear o desbloquear a un remitente: { op: 'block' | 'unblock', handle }. Bloquear devuelve los hilos que pasó a Hecho. */
export async function POST(req: Request) {
  const limited = await limitByIp(req, 'inbox-block', 60, 60).catch(() => null);
  if (limited) return limited;
  return withOwner(async (owner) => {
    const body = await parseBody(req, subscriptionOpSchema);
    if (body.op === 'block') return iJson({ ok: true, ...(await blockSender(owner, body.handle)) });
    return iJson({ ok: true, ...(await unblockSender(owner, body.handle)) });
  });
}
