import { samlModule } from '@/ee/lib/license';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/**
 * SAML 2.0 SSO (Okta, Microsoft Entra y otros IdP): `/api/sso/saml/login` (empieza el login),
 * `/acs/<workspace>` (el IdP vuelve con la respuesta firmada) y `/metadata/<workspace>` (metadata
 * del SP). Lo resuelve ee/saml con una licencia Enterprise que incluya `sso`; sin ella, 403.
 * Públicas a propósito: el que llega todavía no tiene sesión; la respuesta del IdP se valida
 * con su firma y queda atada al pedido y al navegador que lo empezó.
 */
type Ctx = { params: Promise<{ path: string[] }> };

async function handle(req: Request, props: Ctx): Promise<Response> {
  const saml = await samlModule();
  if (!saml) {
    return new Response(JSON.stringify({ error: 'not_licensed', detail: 'SAML SSO needs a zerosoft Enterprise license that includes sso.' }), {
      status: 403,
      headers: { 'content-type': 'application/json' },
    });
  }
  const { path = [] } = await props.params;
  return saml.handleSamlRequest(req, path);
}

export const GET = handle;
export const POST = handle;
