import { iJson, withOwner, withOwnerWs } from '@/lib/inbox/http';
import { loadInternalSet } from '@/lib/internal-contacts';
import { InboxError } from '@/lib/inbox/types';
import { briefCardOn, briefKey, briefOff, cleanDay, dismissBrief, inboxBriefPayload, restoreBrief } from '@/lib/daily-brief';
import { cleanDayStart, digestLocale } from '@/lib/wa-day-digest';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 60;

/**
 * El resumen del día de Inbox de la persona (solo sus chats; lib/daily-brief.ts). ?day=<AAAA-MM-DD>, su día local,
 * y ?start=<ISO>, cuándo empezó.
 */
export async function GET(req: Request) {
  return withOwnerWs(async (owner, { ws }) => {
    const sp = new URL(req.url).searchParams;
    const day = cleanDay(sp.get('day'));
    if (!day) throw new InboxError('invalid_input', 400);
    // Apagada (como arranca): no se arma nada.
    if (!(await briefCardOn(owner))) return iJson(briefOff(day));
    // Lo interno del workspace activo no está por responder (lib/internal-contacts.ts), como en la vista.
    return iJson(await inboxBriefPayload(owner, day, new Date(), await loadInternalSet(ws, { inboxOwner: owner }), cleanDayStart(sp.get('start'))));
  });
}

/**
 * { action: 'dismiss', day }: cerrar la tarjeta por hoy; { action: 'restore' }: deshacerlo. { action: 'digest', start,
 * locale }: el resumen del día con IA de sus chats de WhatsApp de hoy (lib/inbox/day-digest.ts), sin guardar nada.
 */
export async function POST(req: Request) {
  return withOwner(async (owner) => {
    const b = (await req.json().catch(() => null)) as { action?: unknown; day?: unknown; start?: unknown; locale?: unknown } | null;
    if (b?.action === 'digest') {
      // Solo desde la tarjeta: apagada, no se gasta IA.
      if (!(await briefCardOn(owner))) throw new InboxError('brief_off', 403);
      const { inboxDayDigest } = await import('@/lib/inbox/day-digest');
      return iJson({ digest: await inboxDayDigest(owner, cleanDayStart(b.start), digestLocale(b.locale)) });
    }
    if (b?.action === 'restore') {
      await restoreBrief(owner, briefKey('inbox'));
      return iJson({ ok: true, dismissed: false });
    }
    const day = cleanDay(b?.day);
    if (b?.action !== 'dismiss' || !day) throw new InboxError('invalid_input', 400);
    await dismissBrief(owner, briefKey('inbox'), day);
    return iJson({ ok: true, day, dismissed: true });
  });
}
