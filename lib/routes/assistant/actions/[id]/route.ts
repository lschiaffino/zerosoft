import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { decideAction } from '@/lib/assistant/actions';
import { assistantUser, localeOf } from '@/lib/assistant/http';
import { createTokenFromCard, sameOriginRequest } from '@/lib/assistant/token-create';

export const dynamic = 'force-dynamic';

const STATUS: Record<string, number> = {
  not_found: 404,
  not_pending: 409,
  forbidden: 403,
  confirm_text_mismatch: 400,
  invalid_body: 400,
  scope_not_allowed: 403,
  rate_limited: 429,
  failed: 500,
};

/** Nada de lo que responde esta ruta se guarda en cachés (la respuesta de un token lleva su valor, una sola vez). */
const NO_STORE = { 'cache-control': 'no-store' };

/**
 * Confirmar o cancelar una acción del asistente. Es el único camino por el
 * que el asistente escribe: el clic de la persona, con su sesión de ahora.
 *
 * `create_token` es el botón "Crear token" de la tarjeta de un token de API:
 * pide además mismo origen, y es la única respuesta que lleva el valor del
 * token (lib/assistant/token-create.ts). No se guarda en ningún lado.
 */
export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const user = await assistantUser();
  if (user instanceof NextResponse) return user;
  const { id } = await params;
  const body: unknown = await req.json().catch(() => null);
  if (body && typeof body === 'object' && (body as { decision?: unknown }).decision === 'create_token') {
    if (!sameOriginRequest(req)) return NextResponse.json({ error: 'forbidden' }, { status: 403, headers: NO_STORE });
    const b = body as { locale?: unknown; token?: unknown };
    const res = await createTokenFromCard({ user, locale: localeOf(b.locale), id, choice: b.token });
    if ('error' in res) return NextResponse.json(res, { status: STATUS[res.error] ?? 400, headers: NO_STORE });
    return NextResponse.json(res, { headers: NO_STORE });
  }
  const parsed = z
    .object({ decision: z.enum(['confirm', 'cancel']), typed: z.string().max(300).optional(), option: z.enum(['once', 'always']).optional(), locale: z.string().max(5).optional() })
    .safeParse(body);
  if (!parsed.success) return NextResponse.json({ error: 'invalid_body' }, { status: 400 });
  const res = await decideAction({ user, locale: localeOf(parsed.data.locale), id, decision: parsed.data.decision, typed: parsed.data.typed, option: parsed.data.option });
  if ('error' in res) return NextResponse.json(res, { status: STATUS[res.error] ?? 400 });
  return NextResponse.json(res);
}
