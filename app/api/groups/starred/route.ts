import { NextResponse } from 'next/server';
import { groupsSession, sessionViewer } from '@/lib/groups-http';
import { starredMessages } from '@/lib/groups-starred';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/**
 * Los mensajes destacados de todos los chats que quien pide ve (lib/groups-starred.ts), lo más nuevo primero: la lista
 * "Mensajes destacados" de WhatsApp Web. Destacar y quitar el destacado sigue en /api/groups/messages/:id.
 */
export async function GET() {
  const s = await groupsSession();
  if (s instanceof NextResponse) return s;
  return NextResponse.json({ items: await starredMessages(await sessionViewer(s)) });
}
