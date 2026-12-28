import { NextResponse, type NextRequest } from 'next/server';
import { samlModule } from '@/ee/lib/license';
import { isResponse, teamsCtx } from '@/lib/teams-http';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/**
 * SSO SAML del workspace activo (Ajustes › Workspace › SSO SAML). Solo owner y admins.
 * GET: `{ licensed, sp, connection, domains }`. PUT: guarda el IdP (metadata por URL o XML, o
 * entityID + URL de SSO + certificado) y los interruptores `enabled` y `enforce`. POST
 * `{ domain }`: prueba un dominio por DNS. DELETE: borra la conexión. Sin licencia con `sso`,
 * GET dice `licensed: false` y lo demás responde 403.
 */
async function handle(req: NextRequest): Promise<Response> {
  const ctx = await teamsCtx('admin');
  if (isResponse(ctx)) return ctx;
  const saml = await samlModule();
  if (!saml) {
    if (req.method === 'GET') return NextResponse.json({ licensed: false });
    return NextResponse.json({ error: 'not_licensed' }, { status: 403 });
  }
  return saml.handleSamlSettings(req, { team: ctx.team, actorId: ctx.realId });
}

export const GET = handle;
export const PUT = handle;
export const POST = handle;
export const DELETE = handle;
