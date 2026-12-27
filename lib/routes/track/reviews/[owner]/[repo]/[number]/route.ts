import { NextRequest, NextResponse } from 'next/server';
import { getCurrentUser } from '@/lib/session';
import { notFound, unauthorized } from '@/lib/track-http';
import { looseLink } from '@/lib/track-pr-review';
import { reviewTargetOf } from '@/lib/track-pr-review-core';
import { reviewGet, reviewPatch, reviewPost } from '@/lib/track-pr-review-http';
import type { SessionUser } from '@/lib/session';
import type { TrackIssueLink } from '@/lib/track-github';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

type Params = { params: Promise<{ owner: string; repo: string; number: string }> };

/**
 * Revisar un PR de la cola de Reviews que no está vinculado a ningún issue: lo mismo que la revisión desde el issue,
 * con el token de GitHub que la persona conectó en Fleet. No hay issue que permita ver nada: lo que GitHub deja ver
 * con ese token es lo que se ve (sin cuenta en Fleet, github_not_connected), y nada queda guardado en Track.
 */
async function target(props: Params): Promise<{ user: SessionUser; link: TrackIssueLink } | NextResponse> {
  const user = await getCurrentUser();
  if (!user) return unauthorized();
  const { owner, repo, number } = await props.params;
  const t = reviewTargetOf(owner, repo, number);
  if (!t) return notFound();
  return { user, link: looseLink(t.repo, t.number) };
}

export async function GET(_req: NextRequest, props: Params) {
  const t = await target(props);
  if (t instanceof NextResponse) return t;
  return reviewGet(t.user, async () => t.link);
}

export async function POST(req: NextRequest, props: Params) {
  const t = await target(props);
  if (t instanceof NextResponse) return t;
  return reviewPost(req, t.user, async () => t.link);
}

export async function PATCH(req: NextRequest, props: Params) {
  const t = await target(props);
  if (t instanceof NextResponse) return t;
  return reviewPatch(req, t.user, async () => t.link);
}
