import { NextRequest, NextResponse } from 'next/server';
import { getCurrentUser, isWorkspaceAdmin, realUserId } from '@/lib/session';
import { revokeApiKey } from '@/lib/api-auth';
import { logCalActivity } from '@/lib/calendar-activity';
import { recordSecurityEvent } from '@/lib/account-security';
import { delegatedIdentity } from '@/lib/mcp/identity';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function DELETE(_req: NextRequest, props: { params: Promise<{ id: string }> }) {
  const params = await props.params;
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: 'unauthorized' }, { status: 401 });

  // Por el MCP, solo las propias (aunque sea admin).
  const onlyMine = isWorkspaceAdmin(user) && !delegatedIdentity() ? undefined : realUserId(user);
  if (!(await revokeApiKey(user.id, params.id, onlyMine))) {
    return NextResponse.json({ error: 'not_found' }, { status: 404 });
  }
  await logCalActivity(user.id, realUserId(user), 'api.key_revoked', { type: 'api_key', id: params.id });
  await recordSecurityEvent({ userId: realUserId(user), teamId: user.workspace?.id ?? null, action: 'api_key.revoke', meta: { id: params.id, ...(delegatedIdentity() ? { via: 'mcp' } : {}) } });
  return new NextResponse(null, { status: 204 });
}
