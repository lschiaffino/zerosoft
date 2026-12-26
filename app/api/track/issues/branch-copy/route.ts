import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { getCurrentUser, realUserId } from '@/lib/session';
import { getAccessibleIssue } from '@/lib/track-data';
import { applyBranchCopy } from '@/lib/track-user-prefs';
import { invalidBody, notFound, unauthorized } from '@/lib/track-http';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const body = z.object({ issueId: z.string().min(1).max(64) }).strict();

/**
 * La persona copió el nombre de la rama de git de un issue: según sus
 * preferencias (Ajustes de Track › Preferencias) el issue pasa a en curso y
 * queda asignado a ella si no tenía a nadie, como en Linear. Responde
 * `{ issue }` con el issue cambiado, o `{ issue: null }` si no cambió nada.
 */
export async function POST(req: NextRequest) {
  const user = await getCurrentUser();
  if (!user) return unauthorized();
  const parsed = body.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return invalidBody(parsed.error);
  const found = await getAccessibleIssue(parsed.data.issueId, user.team?.id ?? null, user.id);
  if (!found) return notFound();
  return NextResponse.json({ issue: await applyBranchCopy(found.issue.id, realUserId(user), user.id) });
}
