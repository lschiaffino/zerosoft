import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { getCurrentUser, realUserId } from '@/lib/session';
import { getAccessibleIssue, updateIssue } from '@/lib/track-data';
import { descriptionText, getDescriptionVersion, listDescriptionVersions, snapshotDescription } from '@/lib/track-description-history';
import { invalidBody, notFound, unauthorized } from '@/lib/track-http';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/**
 * Versiones anteriores de la descripción de un issue (?issue=<id>), para quien puede ver el issue. `current` es el
 * texto de hoy: el diálogo marca qué cambió entre la versión elegida y ese texto.
 */
export async function GET(req: NextRequest) {
  const user = await getCurrentUser();
  if (!user) return unauthorized();
  const id = req.nextUrl.searchParams.get('issue') ?? '';
  const found = id ? await getAccessibleIssue(id, user.team?.id ?? null, user.id) : null;
  if (!found) return notFound();
  return NextResponse.json({ rows: await listDescriptionVersions(found.issue.id), current: descriptionText(found.issue.description) });
}

const restoreBody = z.object({ issue: z.string().min(1).max(64), version: z.string().min(1).max(64) });

/**
 * Restaurar una versión: pasa a ser la descripción del issue. El texto que había queda guardado como una versión
 * más (siempre, aunque la persona lo haya editado recién), así restaurar nunca pierde nada.
 */
export async function POST(req: NextRequest) {
  const user = await getCurrentUser();
  if (!user) return unauthorized();
  const parsed = restoreBody.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return invalidBody(parsed.error);
  const found = await getAccessibleIssue(parsed.data.issue, user.team?.id ?? null, user.id);
  if (!found) return notFound();
  const description = await getDescriptionVersion(found.issue.id, parsed.data.version);
  if (description === null) return notFound();
  const actor = realUserId(user);
  if (description !== found.issue.description) {
    await snapshotDescription(found.issue.id, found.issue.description, actor, { force: true });
    // updateIssue registra la actividad y avisa; su propia versión no se repite (la persona acaba de guardar una).
    await updateIssue(found.issue.id, { description }, actor);
  }
  return NextResponse.json({ rows: await listDescriptionVersions(found.issue.id), text: descriptionText(description) });
}
