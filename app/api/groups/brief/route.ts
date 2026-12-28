import { NextResponse } from 'next/server';
import { aiBlocked, groupsError, groupsSession, handleGroupsError, readJson, sessionViewer } from '@/lib/groups-http';
import { briefCardOn, briefDismissed, briefEmailOn, briefKey, briefOff, cleanDay, cleanDayEnd, dismissBrief, linesBrief, restoreBrief } from '@/lib/daily-brief';
import { linesDayDigest } from '@/lib/groups-day-digest';
import { cleanDayStart, digestLocale } from '@/lib/wa-day-digest';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 60;

const NO_STORE = { 'cache-control': 'private, no-store' };

/**
 * El resumen del día de Lines de quien pide (lib/daily-brief.ts), con lo que ve. ?day=<AAAA-MM-DD> (su día local),
 * ?start=<ISO> y ?end=<ISO> (el comienzo y el fin de ese día): si ya la cerró hoy en este workspace, `dismissed`.
 */
export async function GET(req: Request) {
  const s = await groupsSession();
  if (s instanceof NextResponse) return s;
  const sp = new URL(req.url).searchParams;
  const day = cleanDay(sp.get('day'));
  if (!day) return groupsError(400, 'invalid_input');
  // Apagada (como arranca): no se arma nada.
  if (!(await briefCardOn(s.me))) return NextResponse.json(briefOff(day), { headers: NO_STORE });
  const dismissed = await briefDismissed(s.me, briefKey('lines', s.ws), day);
  // Cerrada por hoy: no hace falta armarla.
  if (dismissed) return NextResponse.json({ day, dismissed, email: false, brief: null }, { headers: NO_STORE });
  const [brief, email] = await Promise.all([linesBrief(await sessionViewer(s), new Date(), { dayEnd: cleanDayEnd(sp.get('end')), dayStart: cleanDayStart(sp.get('start')) }), briefEmailOn(s.me)]);
  return NextResponse.json({ day, dismissed, email, brief }, { headers: NO_STORE });
}

/**
 * { action: 'dismiss', day }: cerrar la tarjeta por hoy (vuelve mañana); { action: 'restore' }: deshacerlo.
 * { action: 'digest', start, locale }: el resumen del día con IA de los chats de hoy que quien pide ve
 * (lib/groups-day-digest.ts); no guarda nada (el límite de pedidos de escritura lo frena igual: cada uno gasta IA).
 */
export async function POST(req: Request) {
  const s = await groupsSession({ write: true });
  if (s instanceof NextResponse) return s;
  const b = await readJson(req);
  if (b.action === 'digest') {
    // Solo desde la tarjeta: apagada, no se gasta IA.
    if (!(await briefCardOn(s.me))) return groupsError(403, 'brief_off');
    const viewer = await sessionViewer(s);
    const blocked = aiBlocked(viewer);
    if (blocked) return blocked;
    try {
      return NextResponse.json({ digest: await linesDayDigest(viewer, cleanDayStart(b.start), digestLocale(b.locale)) }, { headers: NO_STORE });
    } catch (err) {
      return handleGroupsError(err);
    }
  }
  if (b.action === 'restore') {
    await restoreBrief(s.me, briefKey('lines', s.ws));
    return NextResponse.json({ ok: true, dismissed: false }, { headers: NO_STORE });
  }
  const day = cleanDay(b.day);
  if (b.action !== 'dismiss' || !day) return groupsError(400, 'invalid_input');
  await dismissBrief(s.me, briefKey('lines', s.ws), day);
  return NextResponse.json({ ok: true, day, dismissed: true }, { headers: NO_STORE });
}
