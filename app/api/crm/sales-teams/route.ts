import { NextRequest, NextResponse } from 'next/server';
import { getCurrentUser, isWorkspaceAdmin } from '@/lib/session';
import { createSalesTeam, listSalesTeams, SalesTeamError } from '@/lib/crm-visibility';
import { salesTeamCreateSchema } from '@/lib/crm-schema';
import { crmError, forbidden, invalidBody, unauthorized } from '@/lib/crm-http';
import { logCrmAudit } from '@/lib/crm-audit';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET() {
  const user = await getCurrentUser();
  if (!user) return unauthorized();
  return NextResponse.json({ teams: await listSalesTeams(user.id) });
}

export async function POST(req: NextRequest) {
  const user = await getCurrentUser();
  if (!user) return unauthorized();
  if (!isWorkspaceAdmin(user)) return forbidden();
  const body: unknown = await req.json().catch(() => null);
  const parsed = salesTeamCreateSchema.safeParse(body);
  if (!parsed.success) return invalidBody(parsed.error);
  try {
    const team = await createSalesTeam(user.id, parsed.data);
    await logCrmAudit(user, 'settings.team_created', { target: parsed.data.name, headers: req.headers });
    return NextResponse.json(team, { status: 201 });
  } catch (err) {
    if (err instanceof SalesTeamError) return crmError(400, err.code);
    throw err;
  }
}
