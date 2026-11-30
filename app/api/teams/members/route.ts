import { NextRequest, NextResponse } from 'next/server';
import { loadDirectory } from '@/lib/workspace-directory';
import { inviteAppsOf, peopleAppsOf } from '@/lib/capabilities';
import { isResponse, publicBase, teamsCtx } from '@/lib/teams-http';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/**
 * GET: personas, invitaciones pendientes y subequipos del workspace activo. Un
 * member con capacidades ve además sus invitaciones delegadas y los pedidos de
 * acceso a las apps que gestiona (lib/workspace-directory.ts).
 */
export async function GET(req: NextRequest) {
  const ctx = await teamsCtx();
  if (isResponse(ctx)) return ctx;
  const dir = await loadDirectory(ctx.team, ctx.role, publicBase(req), ctx.user.apps ?? '*', ctx.realId, { peopleApps: peopleAppsOf(ctx.user), inviteApps: inviteAppsOf(ctx.user) });
  return NextResponse.json({ ...dir, me: ctx.realId, role: ctx.role });
}
