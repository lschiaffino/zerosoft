import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { getCurrentUser, realUserId } from '@/lib/session';
import { invalidBody, unauthorized } from '@/lib/crm-http';
import { getCrmNotifyPrefs, setCrmNotifyPrefs } from '@/lib/crm-notify-prefs';
import { ADMIN_ONLY_EVENTS, CRM_NOTIFY_CHANNELS, CRM_NOTIFY_EVENTS, OPT_IN_EVENTS, OWN_EMAIL_EVENTS } from '@/lib/crm-notify-prefs-shared';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const channelSchema = z.object({ inbox: z.boolean().optional(), email: z.boolean().optional() }).strict();
/** Un campo por evento de CRM_NOTIFY_EVENTS (escritos a mano para que el catálogo del MCP los lea). */
const prefsSchema = z
  .object({
    assigned: channelSchema.optional(),
    mention: channelSchema.optional(),
    taskDue: channelSchema.optional(),
    form: channelSchema.optional(),
    quote: channelSchema.optional(),
    approval: channelSchema.optional(),
    documentView: channelSchema.optional(),
    sequence: channelSchema.optional(),
    follow: channelSchema.optional(),
    dataQuality: channelSchema.optional(),
  })
  .strict() satisfies z.ZodType<Partial<Record<(typeof CRM_NOTIFY_EVENTS)[number], unknown>>>;

function payload(prefs: Awaited<ReturnType<typeof getCrmNotifyPrefs>>) {
  return { events: CRM_NOTIFY_EVENTS, channels: CRM_NOTIFY_CHANNELS, ownEmailEvents: [...OWN_EMAIL_EVENTS], optInEvents: [...OPT_IN_EVENTS], adminOnlyEvents: [...ADMIN_ONLY_EVENTS], prefs };
}

/** Tus avisos del CRM: por evento, si llegan a la bandeja y si llegan por email. */
export async function GET() {
  const user = await getCurrentUser();
  if (!user) return unauthorized();
  return NextResponse.json(payload(await getCrmNotifyPrefs(realUserId(user))));
}

/** Cambia tus avisos del CRM. Manda solo lo que cambia: `{ "quote": { "email": true } }`. Son de cada persona, no del workspace. */
export async function PUT(req: NextRequest) {
  const user = await getCurrentUser();
  if (!user) return unauthorized();
  const parsed = prefsSchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return invalidBody(parsed.error);
  return NextResponse.json(payload(await setCrmNotifyPrefs(realUserId(user), parsed.data)));
}
