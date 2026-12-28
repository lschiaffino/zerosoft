import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { getCurrentUser, realUserId } from '@/lib/session';
import { undoImport } from '@/lib/crm-import-history';
import { sessionImportViewer } from '@/lib/crm-import-history-viewer';
import { crmError, forbidden, limitAction, notFound, unauthorized } from '@/lib/crm-http';
import { logCrmAudit } from '@/lib/crm-audit';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
// Deshacer una importación grande manda miles de registros a la papelera.
export const maxDuration = 60;

const undoSchema = z.object({ id: z.string().min(1).max(80) });

/**
 * Deshace una importación: manda a la papelera los registros que creó (no los
 * que actualizó) y que quien deshace ve. Un admin, cualquier importación; un
 * miembro, solo las suyas.
 */
export async function POST(req: NextRequest) {
  const user = await getCurrentUser();
  if (!user) return unauthorized();
  const limited = await limitAction(realUserId(user), 'import-undo', 30, 3600);
  if (limited) return limited;
  const parsed = undoSchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return crmError(400, 'invalid_input');
  const res = await undoImport(await sessionImportViewer(user), parsed.data.id);
  if (!res.ok) return res.code === 'forbidden' ? forbidden() : notFound();
  await logCrmAudit(user, 'import.undone', { count: res.deleted, headers: req.headers });
  return NextResponse.json({ deleted: res.deleted });
}
