import { NextRequest, NextResponse } from 'next/server';
import { limitByIp } from '@/lib/rate-limit';
import { handleMsteamsMessage, msteamsIntegrationFor, msteamsNotReadyReply, verifyMsteamsSignature, type MsteamsActivity } from '@/lib/track-msteams';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/**
 * Outgoing webhook de Microsoft Teams (?i=<id de la integración>): un mensaje
 * que menciona a Track en un canal. Firmado con `Authorization: HMAC <base64>`
 * (el token de seguridad que dio Teams). La respuesta se publica en el hilo.
 */
export async function POST(req: NextRequest) {
  const id = (req.nextUrl.searchParams.get('i') ?? '').slice(0, 64);
  // Todo llega desde las IPs de Microsoft: el tope es por integración.
  const limited = await limitByIp(req, 'track-msteams-outgoing', 120, 60, id);
  if (limited) return limited;
  const raw = await req.text();
  if (raw.length > 200_000) return NextResponse.json({ error: 'too_large' }, { status: 413 });
  const found = id ? await msteamsIntegrationFor(id) : null;
  if (!found) return NextResponse.json({ error: 'not_found' }, { status: 404 });
  // Sin token todavía (recién activado): Teams igual muestra la respuesta, que dice qué falta.
  if (!found.token) return NextResponse.json(msteamsNotReadyReply(found.row));
  if (!verifyMsteamsSignature(found.token, raw, req.headers.get('authorization'))) {
    return NextResponse.json({ error: 'invalid_signature' }, { status: 401 });
  }
  let activity: MsteamsActivity;
  try {
    activity = JSON.parse(raw) as MsteamsActivity;
  } catch {
    return NextResponse.json({ error: 'invalid_json' }, { status: 400 });
  }
  return NextResponse.json(await handleMsteamsMessage(found.row, activity));
}
