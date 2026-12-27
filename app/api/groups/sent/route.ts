import { NextResponse } from 'next/server';
import { groupsSession, sessionViewer } from '@/lib/groups-http';
import { sentChats } from '@/lib/groups-sent';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/**
 * Los chats donde quien pide escribió desde zerosoft, de su último mensaje al más viejo (lib/groups-sent.ts): la vista
 * Enviados de Lines. Solo los chats que ve.
 */
export async function GET() {
  const s = await groupsSession();
  if (s instanceof NextResponse) return s;
  return NextResponse.json({ chats: await sentChats(await sessionViewer(s)) });
}
