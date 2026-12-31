import { NextResponse } from 'next/server';
import { requireApiUser } from '@/lib/api-auth';
import { v1Json, v1Viewer } from '@/lib/groups-v1';
import { relaySend } from '@/lib/relay/core';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/**
 * POST /api/v1/groups/messages
 * { from: <id del número>, to: <teléfono con código de país>, body: <texto> }
 *
 * Manda un WhatsApp a un teléfono sin tener que buscar antes el chat: abre el chat 1:1 de ese número con ese
 * teléfono (o lo crea) y manda por el camino de siempre. La key actúa como la persona que la creó: solo desde los
 * números que ve en Lines.
 */
export async function POST(req: Request) {
  const auth = await requireApiUser(req, 'groups:write');
  if ('res' in auth) return auth.res;
  const b = await v1Json(req);
  const res = await relaySend(await v1Viewer(auth), auth.personId, { from: b.from, to: b.to, body: b.body });
  return NextResponse.json(res.json, { status: res.status });
}
