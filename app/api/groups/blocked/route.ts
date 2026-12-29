import { NextResponse } from 'next/server';
import { groupsError, groupsSession, handleGroupsError, numberGuard, pageLocale, readJson, sessionViewer, str } from '@/lib/groups-http';
import { blockCandidates, lineDmVisible, listBlocked } from '@/lib/groups-blocked';
import { blockProvider } from '@/lib/groups-block';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

function numberParam(req: Request): string {
  return (new URL(req.url).searchParams.get('number') ?? '').slice(0, 100);
}

/**
 * Los contactos bloqueados de una línea, como Ajustes › Privacidad › Contactos bloqueados de WhatsApp. Quien
 * administra la línea. Con `?candidates=1&q=`: los chats 1:1 sin bloquear para "Agregar".
 */
export async function GET(req: Request) {
  const s = await groupsSession();
  if (s instanceof NextResponse) return s;
  const row = await numberGuard(s, numberParam(req));
  if (row instanceof NextResponse) return row;
  try {
    const viewer = await sessionViewer(s);
    const params = new URL(req.url).searchParams;
    const locale = pageLocale(req);
    if (params.get('candidates') === '1') {
      return NextResponse.json({ candidates: await blockCandidates(viewer, row.id, params.get('q') ?? '', locale) });
    }
    return NextResponse.json({ blocked: await listBlocked(viewer, row.id, locale), canBlock: !!blockProvider(row) });
  } catch (err) {
    return handleGroupsError(err);
  }
}

/** Bloquea o desbloquea en WhatsApp un chat 1:1 de la línea: `{ chatId, block }`. */
export async function POST(req: Request) {
  const s = await groupsSession({ write: true });
  if (s instanceof NextResponse) return s;
  const row = await numberGuard(s, numberParam(req));
  if (row instanceof NextResponse) return row;
  const body = await readJson(req);
  const chatId = str(body.chatId, 100) ?? '';
  if (!chatId || typeof body.block !== 'boolean') return groupsError(400, 'invalid_input');
  try {
    const viewer = await sessionViewer(s);
    if (!(await lineDmVisible(viewer, row.id, chatId))) return groupsError(404, 'not_found');
    const { setChatBlocked } = await import('@/lib/groups-block');
    await setChatBlocked(s.ws, chatId, body.block);
    return NextResponse.json({ ok: true });
  } catch (err) {
    return handleGroupsError(err);
  }
}
