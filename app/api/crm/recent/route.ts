import { NextRequest, NextResponse } from 'next/server';
import { getCurrentUser } from '@/lib/session';
import { userCanUseApp } from '@/lib/workspace';
import { sessionScope } from '@/lib/crm-visibility';
import { listRecentCrmRecords, parseRecentRefs } from '@/lib/crm-recent';
import { forbidden, unauthorized } from '@/lib/crm-http';
import { noStore } from '@/lib/no-store';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/**
 * GET ?r=contact:<id>,deal:<id>,… → los registros vistos hace poco que la persona ve ahora (nombre y un dato),
 * en el orden pedido. Solo lectura: la lista vive en el navegador (components/crm/recentRecords.ts).
 */
export async function GET(req: NextRequest) {
  const user = await getCurrentUser();
  if (!user) return unauthorized();
  if (!userCanUseApp(user, 'crm')) return forbidden();
  const refs = parseRecentRefs(req.nextUrl.searchParams.get('r'));
  const rows = refs.length ? await listRecentCrmRecords(user.id, refs, await sessionScope(user)) : [];
  return noStore(NextResponse.json({ rows }));
}
