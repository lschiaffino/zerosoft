import { NextResponse } from 'next/server';
import { getCurrentUser } from '@/lib/session';
import { listImportHistory } from '@/lib/crm-import-history';
import { sessionImportViewer } from '@/lib/crm-import-history-viewer';
import { unauthorized } from '@/lib/crm-http';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** Importaciones CSV anteriores: un admin ve todas, un miembro las suyas. */
export async function GET() {
  const user = await getCurrentUser();
  if (!user) return unauthorized();
  return NextResponse.json({ rows: await listImportHistory(await sessionImportViewer(user)) });
}
