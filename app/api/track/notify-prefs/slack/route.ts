import { NextResponse } from 'next/server';
import { z } from 'zod';
import { getCurrentUser, realUserId } from '@/lib/session';
import { delegatedIdentity } from '@/lib/mcp/identity';
import { limitWrites } from '@/lib/write-limit';
import { trackWorkspaceId } from '@/lib/track-labels';
import { cancelSlackDmRequest, connectSlackDm, disconnectSlackDm, getSlackLink, setSlackDmPrefs, SLACK_DM_TYPES, slackDmAccess, slackDmState, slackRequestRefusal } from '@/lib/track-slack-dm';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const NO_STORE = { 'cache-control': 'private, no-store' };

/**
 * Avisos de Track por DM de Slack (Ajustes de Track › Avisos): de la persona
 * real y del workspace en el que está. Nunca con un token delegado.
 */
async function person(): Promise<{ me: string; ws: string } | NextResponse> {
  if (delegatedIdentity()) return NextResponse.json({ error: 'unauthorized' }, { status: 401 });
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: 'unauthorized' }, { status: 401 });
  return { me: realUserId(user), ws: trackWorkspaceId(user.team?.id ?? null, user.id) };
}

function stateResponse(state: Awaited<ReturnType<typeof slackDmState>>, status = 200): NextResponse {
  return NextResponse.json(state, { status, headers: NO_STORE });
}

export async function GET() {
  const who = await person();
  if (who instanceof NextResponse) return who;
  return stateResponse(await slackDmState(who.ws, who.me));
}

const connectSchema = z.object({ locale: z.enum(['en', 'es', 'pt']).optional() }).strict();

/**
 * Prender (o volver a mandar la confirmación): busca a la persona en el Slack
 * del workspace por su email y le manda a esa cuenta un DM con el link para
 * confirmar en Track (./confirm); los avisos arrancan ahí. 404 no_match si no
 * está (y no se prende).
 */
export async function POST(req: Request) {
  const who = await person();
  if (who instanceof NextResponse) return who;
  // Cada intento es una consulta a Slack y puede mandar un DM: pocas por minuto y por hora.
  const limited = (await limitWrites('track-slack-link', who.me, 10, 60)) ?? (await limitWrites('track-slack-confirm', who.me, 8, 3600));
  if (limited) return limited;
  // Solo JSON y desde esta app: un formulario u otra página no puede vincular la cuenta de nadie.
  const refusal = slackRequestRefusal(req);
  if (refusal) return NextResponse.json({ error: refusal === 'json' ? 'json_required' : 'forbidden' }, { status: refusal === 'json' ? 415 : 403 });
  const parsed = connectSchema.safeParse((await req.json().catch(() => null)) ?? {});
  if (!parsed.success) return NextResponse.json({ error: 'invalid_input' }, { status: 400 });
  const res = await connectSlackDm(who.ws, who.me, { locale: parsed.data.locale });
  const state = await slackDmState(who.ws, who.me);
  if (res.ok) return stateResponse(state);
  const status = { not_configured: 503, not_connected: 409, guest: 403, no_access: 403, no_match: 404, slack_error: 502 }[res.reason];
  return NextResponse.json({ error: res.reason, state }, { status, headers: NO_STORE });
}

const prefsSchema = z
  .object({
    enabled: z.boolean().optional(),
    types: z.array(z.enum(SLACK_DM_TYPES)).min(1).max(SLACK_DM_TYPES.length).optional(),
  })
  .strict();

/** { enabled?, types? }: prender o apagar y qué tipos de aviso. Prender pide la cuenta vinculada en este workspace. */
export async function PUT(req: Request) {
  const who = await person();
  if (who instanceof NextResponse) return who;
  const limited = await limitWrites('settings', who.me);
  if (limited) return limited;
  const parsed = prefsSchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: 'invalid_input' }, { status: 400 });
  const access = await slackDmAccess(who.ws, who.me);
  if (access !== 'ok') return NextResponse.json({ error: access }, { status: 403 });
  if (parsed.data.enabled && !(await getSlackLink(who.me, who.ws))) return NextResponse.json({ error: 'not_linked' }, { status: 409 });
  await setSlackDmPrefs(who.me, parsed.data);
  return stateResponse(await slackDmState(who.ws, who.me));
}

/**
 * Desvincular la cuenta de Slack en este workspace (si no queda otra, se
 * apagan los DMs). Con ?pending=1, solo cancela el pedido sin confirmar.
 */
export async function DELETE(req: Request) {
  const who = await person();
  if (who instanceof NextResponse) return who;
  const limited = await limitWrites('settings', who.me);
  if (limited) return limited;
  if (new URL(req.url).searchParams.get('pending') === '1') await cancelSlackDmRequest(who.ws, who.me);
  else await disconnectSlackDm(who.ws, who.me);
  return stateResponse(await slackDmState(who.ws, who.me));
}
