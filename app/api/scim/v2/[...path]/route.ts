import { scimModule } from '@/ee/lib/license';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/**
 * SCIM 2.0 para Okta, Microsoft Entra y otros IdP: `/api/scim/v2/Users`,
 * `ServiceProviderConfig`, `ResourceTypes` y `Schemas`. Lo resuelve ee/scim
 * (licencia Enterprise con `scim`); cada pedido se autentica con un token SCIM
 * del workspace (Ajustes › Workspace › SCIM), no con una sesión.
 */
type Ctx = { params: Promise<{ path: string[] }> };

async function handle(req: Request, props: Ctx): Promise<Response> {
  const scim = await scimModule();
  if (!scim) {
    const body = {
      schemas: ['urn:ietf:params:scim:api:messages:2.0:Error'],
      status: '403',
      detail: 'SCIM needs a Zerosoft Enterprise license that includes scim.',
    };
    return new Response(JSON.stringify(body), { status: 403, headers: { 'content-type': 'application/scim+json' } });
  }
  const { path = [] } = await props.params;
  return scim.handleScimRequest(req, path);
}

export const GET = handle;
export const POST = handle;
export const PUT = handle;
export const PATCH = handle;
export const DELETE = handle;
