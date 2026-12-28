import { NextResponse } from 'next/server';
import { requireApiUser } from '@/lib/api-auth';
import type { ApiScope } from '@/lib/api-scopes';
import {
  apiErrorResponse,
  apiLinkTicket,
  apiListTicketIssues,
  apiTicketLinkSchema,
  apiTicketQuerySchema,
  apiTicketUnlinkSchema,
  apiUnlinkTicket,
  parseOrThrow,
  type TrackApiCtx,
} from '@/lib/track-api-ops';
import { jsonBody, queryObject } from '@/lib/track-api-http';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/**
 * Issues vinculados a un ticket de Zendesk o a una conversación de Intercom.
 * Lo usa la app del sidebar de Zendesk (con una API key en sus ajustes) y
 * cualquier integración propia. El header `x-zerosoft-app: zendesk` deja el
 * cambio en el audit log como hecho desde Zendesk.
 */
async function withCtx(req: Request, scope: Extract<ApiScope, 'track:read' | 'track:write'>, fn: (ctx: TrackApiCtx) => Promise<unknown>, status = 200) {
  const auth = await requireApiUser(req, scope);
  if ('res' in auth) return auth.res;
  const app = req.headers.get('x-zerosoft-app');
  try {
    return NextResponse.json(await fn({ auth, via: app === 'zendesk' || app === 'intercom' ? app : 'api' }), { status });
  } catch (err) {
    return apiErrorResponse(err);
  }
}

/** Issues vinculados a un ticket de Zendesk o a una conversación de Intercom (provider, ticket). */
export async function GET(req: Request) {
  return withCtx(req, 'track:read', (ctx) => apiListTicketIssues(ctx, parseOrThrow(apiTicketQuerySchema, queryObject(req))));
}

/** Vincula el ticket a un issue existente (issue) o a uno nuevo (create); un ticket puede tener varios issues. */
export async function POST(req: Request) {
  return withCtx(req, 'track:write', async (ctx) => apiLinkTicket(ctx, parseOrThrow(apiTicketLinkSchema, await jsonBody(req))));
}

/** Desvincula un issue del ticket. */
export async function DELETE(req: Request) {
  return withCtx(req, 'track:write', (ctx) => apiUnlinkTicket(ctx, parseOrThrow(apiTicketUnlinkSchema, queryObject(req))));
}
