import { NextResponse } from 'next/server';
import { isArchiveSource, listArchiveHistory } from '@/lib/archive-events';
import { chatAccessSql, maskChatName } from '@/lib/groups-access';
import { groupsSession, sessionViewer } from '@/lib/groups-http';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/**
 * Historial de archivado de Lines (lib/archive-events.ts): solo los chats que quien pide puede ver (los mismos
 * permisos que la lista de chats), lo más nuevo primero. GET ?source=…&cursor=…&limit=…
 */
export async function GET(req: Request) {
  const s = await groupsSession();
  if (s instanceof NextResponse) return s;
  const viewer = await sessionViewer(s);
  const p = new URL(req.url).searchParams;
  const source = p.get('source');
  const page = await listArchiveHistory('lines', viewer.ws, {
    source: isArchiveSource(source) ? source : null,
    cursor: p.get('cursor'),
    limit: Number(p.get('limit')) || 50,
    access: chatAccessSql(viewer),
  });
  return NextResponse.json(
    { ...page, items: page.items.map((i) => ({ ...i, chatName: maskChatName(viewer, i.chatName) })) },
    { headers: { 'cache-control': 'no-store' } },
  );
}
