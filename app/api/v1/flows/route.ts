import { NextResponse } from 'next/server';
import { requireApiUser } from '@/lib/api-auth';
import { listFlows } from '@/lib/flow';
import { toApiFlow } from '@/lib/flow-api';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** Flows del workspace con su trigger y su última corrida (cualquier miembro). */
export async function GET(req: Request) {
  const auth = await requireApiUser(req, 'flows:run');
  if ('res' in auth) return auth.res;
  const flows = await listFlows(auth.user.id, auth.personId);
  return NextResponse.json({ flows: flows.map(toApiFlow) });
}
