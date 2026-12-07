import { NextResponse, type NextRequest } from 'next/server';
import { scimModule } from '@/ee/lib/license';
import { isResponse, teamsCtx } from '@/lib/teams-http';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/**
 * Tokens SCIM del workspace activo (Ajustes › Workspace › SCIM). Solo owner y
 * admins. GET: `{ licensed, tokens }`. POST `{ name }`: crea uno y devuelve el
 * token completo una sola vez. DELETE `?id=`: lo revoca. Sin licencia con
 * `scim`, GET dice `licensed: false` y lo demás responde 403.
 */
async function handle(req: NextRequest): Promise<Response> {
  const ctx = await teamsCtx('admin');
  if (isResponse(ctx)) return ctx;
  const scim = await scimModule();
  if (!scim) {
    if (req.method === 'GET') return NextResponse.json({ licensed: false, tokens: [] });
    return NextResponse.json({ error: 'not_licensed' }, { status: 403 });
  }
  const res = await scim.handleScimTokens(req, { team: ctx.team, actorId: ctx.realId });
  if (req.method !== 'GET' || !res.ok) return res;
  const data = (await res.json()) as Record<string, unknown>;
  return NextResponse.json({ licensed: true, ...data });
}

export const GET = handle;
export const POST = handle;
export const DELETE = handle;
