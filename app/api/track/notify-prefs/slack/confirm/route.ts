import { NextResponse } from 'next/server';
import { z } from 'zod';
import { getCurrentUser, realUserId } from '@/lib/session';
import { delegatedIdentity } from '@/lib/mcp/identity';
import { limitWrites } from '@/lib/write-limit';
import { trackWorkspaceId } from '@/lib/track-labels';
import { confirmSlackDmLink, slackDmState, slackRequestRefusal } from '@/lib/track-slack-dm';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const NO_STORE = { 'cache-control': 'private, no-store' };

const schema = z.object({ token: z.string().max(100), locale: z.enum(['en', 'es', 'pt']).optional() }).strict();

/**
 * Confirmar la cuenta de Slack de los avisos por DM (el link del DM abre
 * Ajustes de Track › Avisos con el token en el fragmento). Solo la persona
 * real que lo pidió, con su sesión y en el workspace del pedido; nunca con un
 * token delegado. 404 invalid_token si no corresponde (sin decir por qué).
 */
export async function POST(req: Request) {
  if (delegatedIdentity()) return NextResponse.json({ error: 'unauthorized' }, { status: 401 });
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: 'unauthorized' }, { status: 401 });
  const me = realUserId(user);
  const ws = trackWorkspaceId(user.team?.id ?? null, user.id);
  const limited = await limitWrites('track-slack-confirm-link', me, 20, 60);
  if (limited) return limited;
  // Solo JSON y desde esta app: un formulario u otra página no puede confirmar nada.
  const refusal = slackRequestRefusal(req);
  if (refusal) return NextResponse.json({ error: refusal === 'json' ? 'json_required' : 'forbidden' }, { status: refusal === 'json' ? 415 : 403 });
  const parsed = schema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: 'invalid_input' }, { status: 400 });
  const res = await confirmSlackDmLink(ws, me, parsed.data.token, { locale: parsed.data.locale });
  const state = await slackDmState(ws, me);
  if (res.ok) return NextResponse.json(state, { headers: NO_STORE });
  if (res.reason === 'invalid') return NextResponse.json({ error: 'invalid_token', state }, { status: 404, headers: NO_STORE });
  return NextResponse.json({ error: res.reason }, { status: 403, headers: NO_STORE });
}
