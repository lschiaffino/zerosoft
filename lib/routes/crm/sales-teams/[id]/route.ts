import { NextRequest, NextResponse } from 'next/server';
import { getCurrentUser, isWorkspaceAdmin } from '@/lib/session';
import { deleteSalesTeam, listSalesTeams, SalesTeamError, updateSalesTeam } from '@/lib/crm-visibility';
import { salesTeamUpdateSchema } from '@/lib/crm-schema';
import { crmError, forbidden, invalidBody, notFound, unauthorized } from '@/lib/crm-http';
import { logCrmAudit } from '@/lib/crm-audit';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

type Ctx = { params: Promise<{ id: string }> };

export async function PATCH(req: NextRequest, props: Ctx) {
  const { id } = await props.params;
  const user = await getCurrentUser();
  if (!user) return unauthorized();
  if (!isWorkspaceAdmin(user)) return forbidden();
  const body: unknown = await req.json().catch(() => null);
  const parsed = salesTeamUpdateSchema.safeParse(body);
  if (!parsed.success) return invalidBody(parsed.error);
  try {
    const team = await updateSalesTeam(user.id, id, parsed.data);
    if (!team) return notFound();
    await logCrmAudit(user, 'settings.team_updated', { target: (team as { name?: string }).name ?? '', headers: req.headers });
    return NextResponse.json(team);
  } catch (err) {
    if (err instanceof SalesTeamError) return crmError(400, err.code);
    throw err;
  }
}

export async function DELETE(req: NextRequest, props: Ctx) {
  const { id } = await props.params;
  const user = await getCurrentUser();
  if (!user) return unauthorized();
  if (!isWorkspaceAdmin(user)) return forbidden();
  const before = (await listSalesTeams(user.id)).find((x) => x.id === id);
  if (!(await deleteSalesTeam(user.id, id))) return notFound();
  await logCrmAudit(user, 'settings.team_deleted', { target: before?.name ?? '', headers: req?.headers });
  return new NextResponse(null, { status: 204 });
}
