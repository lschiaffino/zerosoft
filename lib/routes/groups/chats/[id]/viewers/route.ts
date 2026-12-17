import { NextResponse } from 'next/server';
import { getChatRow } from '@/lib/groups';
import { groupsError, groupsSession, readJson, sessionViewer } from '@/lib/groups-http';
import { canSeeChat } from '@/lib/groups-access';
import { chatKey } from '@/lib/groups-same-chat';
import { leaveViewer, linesViewerScope, listViewers, parseBeat, touchViewer } from '@/lib/chat-viewers';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

type Ctx = { params: Promise<{ id: string }> };

const NO_STORE = { 'cache-control': 'private, no-store' };

/** El scope del chat si la persona lo ve; si no, la respuesta 404. */
async function scopeFor(id: string): Promise<{ scope: string; me: string } | NextResponse> {
  const s = await groupsSession();
  if (s instanceof NextResponse) return s;
  const [viewer, chat] = await Promise.all([sessionViewer(s), getChatRow(s.ws, id)]);
  if (!chat || !(await canSeeChat(viewer, id))) return groupsError(404, 'not_found');
  return { scope: linesViewerScope(s.ws, chatKey(chat), chat.id), me: s.me };
}

/** Quién más del equipo tiene el chat abierto ahora, y si está escribiendo una respuesta. */
export async function GET(_req: Request, ctx: Ctx) {
  const r = await scopeFor((await ctx.params).id);
  if (r instanceof NextResponse) return r;
  return NextResponse.json({ others: await listViewers(r.scope, r.me) }, { headers: NO_STORE });
}

/**
 * Latido de la pantalla con el chat abierto { typing }: marca a la persona (vence sola en unos segundos) y devuelve a
 * los demás, así cada vuelta es un solo pedido. El mismo chat en otra línea cuenta como el mismo.
 */
export async function POST(req: Request, ctx: Ctx) {
  const r = await scopeFor((await ctx.params).id);
  if (r instanceof NextResponse) return r;
  const body = await readJson(req);
  // { leave: true }: lo mismo que DELETE, para el aviso al cerrar la página (sendBeacon solo hace POST).
  if (body.leave === true) {
    await leaveViewer(r.scope, r.me);
    return NextResponse.json({ ok: true }, { headers: NO_STORE });
  }
  const { typing } = parseBeat(body);
  await touchViewer(r.scope, r.me, typing);
  return NextResponse.json({ others: await listViewers(r.scope, r.me) }, { headers: NO_STORE });
}

/** Al cerrar el chat o pasar a otro: deja de figurar en el acto. */
export async function DELETE(_req: Request, ctx: Ctx) {
  const r = await scopeFor((await ctx.params).id);
  if (r instanceof NextResponse) return r;
  await leaveViewer(r.scope, r.me);
  return NextResponse.json({ ok: true }, { headers: NO_STORE });
}
