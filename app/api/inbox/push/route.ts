import { z } from 'zod';
import { countSubscriptions, saveSubscription, validEndpoint, vapidKeys } from '@/lib/groups-push';
import { iJson, parseBody, withOwnerWs } from '@/lib/inbox/http';
import { inboxPushOn, setInboxPush } from '@/lib/inbox/push';
import { InboxError } from '@/lib/inbox/types';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/**
 * Avisos de los mensajes nuevos de WhatsApp de Inbox (lib/inbox/push.ts): si están prendidos, si el servidor tiene
 * push (la clave pública VAPID para suscribir el navegador) y cuántos navegadores tiene la persona en este workspace.
 */
export async function GET() {
  return withOwnerWs(async (owner, { ws }) => {
    const keys = vapidKeys();
    return iJson({ on: await inboxPushOn(owner), publicKey: keys?.publicKey ?? null, devices: await countSubscriptions(ws, owner) });
  });
}

const schema = z.object({
  on: z.boolean(),
  /** PushSubscription.toJSON() de este navegador (la misma suscripción que Lines y Talk). */
  subscription: z.object({ endpoint: z.string().max(2000), keys: z.object({ p256dh: z.string().max(200).optional(), auth: z.string().max(100).optional() }).optional() }).optional(),
});

/** { on, subscription? }: prende o apaga los avisos; al prender, guarda la suscripción de este navegador. */
export async function PUT(req: Request) {
  return withOwnerWs(async (owner, { ws }) => {
    const body = await parseBody(req, schema);
    if (body.on && !vapidKeys()) throw new InboxError('push_disabled', 503);
    if (body.subscription) {
      if (!validEndpoint(body.subscription.endpoint)) throw new InboxError('invalid_input', 400);
      await saveSubscription(ws, owner, body.subscription, req.headers.get('user-agent') ?? '');
    }
    const on = await setInboxPush(owner, body.on);
    return iJson({ on, devices: await countSubscriptions(ws, owner) });
  });
}
