import { NextResponse } from 'next/server';
import { z } from 'zod';
import { getCurrentUser, realUserId } from '@/lib/session';
import { delegatedIdentity } from '@/lib/mcp/identity';
import { limitWrites } from '@/lib/write-limit';
import { saveSubscription, validEndpoint, vapidKeys } from '@/lib/groups-push';
import { countPushDevices, getPushPrefs, PUSH_TYPES, setPushPrefs } from '@/lib/track-push';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const NO_STORE = { 'cache-control': 'private, no-store' };

/**
 * Avisos push de Track (Ajustes de Track › Avisos, lib/track-push.ts): de la
 * persona real. La suscripción del navegador se guarda en el workspace en el
 * que está (el service worker pide los avisos con esa sesión). Nunca con un
 * token delegado.
 */
async function person(): Promise<{ me: string; ws: string } | NextResponse> {
  if (delegatedIdentity()) return NextResponse.json({ error: 'unauthorized' }, { status: 401 });
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: 'unauthorized' }, { status: 401 });
  return { me: realUserId(user), ws: user.id };
}

async function state(me: string) {
  const prefs = await getPushPrefs(me);
  return { available: Boolean(vapidKeys()), publicKey: vapidKeys()?.publicKey ?? null, enabled: prefs.enabled, types: prefs.types, devices: await countPushDevices(me) };
}

export async function GET() {
  const who = await person();
  if (who instanceof NextResponse) return who;
  return NextResponse.json(await state(who.me), { headers: NO_STORE });
}

const schema = z
  .object({
    enabled: z.boolean().optional(),
    types: z.array(z.enum(PUSH_TYPES)).min(1).max(PUSH_TYPES.length).optional(),
    locale: z.enum(['en', 'es', 'pt']).optional(),
    /** PushSubscription.toJSON() de este navegador (la misma suscripción que Lines, Talk e Inbox). */
    subscription: z
      .object({ endpoint: z.string().max(2000), keys: z.object({ p256dh: z.string().max(200).optional(), auth: z.string().max(100).optional() }).optional() })
      .optional(),
  })
  .strict();

/** { enabled?, types?, locale?, subscription? }: prender o apagar, qué tipos, y al prender guarda este navegador. */
export async function PUT(req: Request) {
  const who = await person();
  if (who instanceof NextResponse) return who;
  const limited = await limitWrites('settings', who.me);
  if (limited) return limited;
  const parsed = schema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: 'invalid_input' }, { status: 400 });
  const { subscription, ...prefs } = parsed.data;
  if (prefs.enabled && !vapidKeys()) return NextResponse.json({ error: 'push_disabled' }, { status: 503 });
  if (subscription) {
    if (!validEndpoint(subscription.endpoint)) return NextResponse.json({ error: 'invalid_subscription' }, { status: 400 });
    await saveSubscription(who.ws, who.me, subscription, req.headers.get('user-agent') ?? '');
  }
  // Prender sin ningún navegador suscripto no serviría: se pide la suscripción de este.
  if (prefs.enabled && !subscription && (await countPushDevices(who.me)) === 0) return NextResponse.json({ error: 'no_device' }, { status: 409 });
  await setPushPrefs(who.me, prefs);
  return NextResponse.json(await state(who.me), { headers: NO_STORE });
}
