import { NextRequest, NextResponse } from 'next/server';
import { getCurrentUser, realUserId } from '@/lib/session';
import { getAccessibleIssue } from '@/lib/track-data';
import { commentReactionSchema } from '@/lib/track-schema';
import { isAllowedReaction, listIssueOwnReactions, toggleIssueReaction } from '@/lib/track-ux';
import { invalidBody, notFound, trackError, unauthorized } from '@/lib/track-http';
import { notifyIssueReaction } from '@/lib/track-reaction-notify';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

type Params = { params: Promise<{ id: string }> };

/** Reacciones con emoji en el issue mismo (debajo de la descripción). */
export async function GET(_req: NextRequest, props: Params) {
  const params = await props.params;
  const user = await getCurrentUser();
  if (!user) return unauthorized();
  const found = await getAccessibleIssue(params.id, user.team?.id ?? null, user.id);
  if (!found) return notFound();
  return NextResponse.json({ reactions: await listIssueOwnReactions(found.issue.id) });
}

/** Pone o saca una reacción de la persona en el issue; devuelve las reacciones del issue. */
export async function POST(req: NextRequest, props: Params) {
  const params = await props.params;
  const user = await getCurrentUser();
  if (!user) return unauthorized();
  const found = await getAccessibleIssue(params.id, user.team?.id ?? null, user.id);
  if (!found) return notFound();

  const body: unknown = await req.json().catch(() => null);
  const parsed = commentReactionSchema.safeParse(body);
  if (!parsed.success) return invalidBody(parsed.error);
  if (!isAllowedReaction(parsed.data.emoji)) return trackError(400, 'invalid_reaction');

  const actorId = realUserId(user);
  const active = await toggleIssueReaction(found.issue.id, actorId, parsed.data.emoji);
  // Aviso a quien creó el issue (agrupado, nunca por la propia); no lanza.
  await notifyIssueReaction({ issueId: found.issue.id, actorId, emoji: parsed.data.emoji, active });
  return NextResponse.json({ active, reactions: await listIssueOwnReactions(found.issue.id) });
}
