import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { issueAccess } from '@/lib/track-triage-http';
import { invalidBody, trackError } from '@/lib/track-http';
import { rateLimit } from '@/lib/rate-limit';
import { PrReviewError, loadPrReview, prLinkOf, submitPrReview } from '@/lib/track-pr-review';
import { MAX_COMMENT_CHARS, MAX_DRAFT_COMMENTS } from '@/lib/track-pr-review-core';
import type { SessionUser } from '@/lib/session';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const NO_STORE = { 'cache-control': 'private, no-store' };

/** Workspace y persona dueña de la cuenta de GitHub en Fleet (la que actúa, si es una sesión "como"). */
function owner(user: SessionUser): { ws: string; person: string } {
  return { ws: user.id, person: (user.actingUser ?? user).id };
}

function fail(err: unknown): NextResponse {
  if (err instanceof PrReviewError) return trackError(err.status, err.code);
  throw err;
}

/** El PR vinculado para revisar: cabecera, diff, reviews y comentarios en líneas (código privado: nunca se cachea). */
export async function GET(_req: NextRequest, props: { params: Promise<{ id: string; linkId: string }> }) {
  const { id, linkId } = await props.params;
  const a = await issueAccess(id);
  if (!a.ok) return a.res;
  try {
    const link = await prLinkOf(a.issue.id, linkId);
    const { ws, person } = owner(a.user);
    return NextResponse.json(await loadPrReview(ws, person, link), { headers: NO_STORE });
  } catch (err) {
    return fail(err);
  }
}

const schema = z.object({
  event: z.enum(['APPROVE', 'REQUEST_CHANGES', 'COMMENT']),
  body: z.string().max(MAX_COMMENT_CHARS).default(''),
  commitId: z.string().regex(/^[0-9a-f]{7,64}$/i).or(z.literal('')).default(''),
  comments: z
    .array(
      z.object({
        path: z.string().min(1).max(500),
        line: z.number().int().min(1).max(10_000_000),
        side: z.enum(['LEFT', 'RIGHT']),
        body: z.string().min(1).max(MAX_COMMENT_CHARS),
      }),
    )
    .max(MAX_DRAFT_COMMENTS)
    .default([]),
});

/** Envía la review a GitHub como la persona (su cuenta de Fleet): aprobar, pedir cambios o comentar, con comentarios en líneas. */
export async function POST(req: NextRequest, props: { params: Promise<{ id: string; linkId: string }> }) {
  const { id, linkId } = await props.params;
  const a = await issueAccess(id);
  if (!a.ok) return a.res;
  const parsed = schema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return invalidBody(parsed.error);
  const { ws, person } = owner(a.user);
  const limited = await rateLimit(`track-pr-review:${person}`, 30, 60);
  if (!limited.ok) return trackError(429, 'rate_limited');
  try {
    const link = await prLinkOf(a.issue.id, linkId);
    return NextResponse.json(await submitPrReview(ws, person, link, parsed.data), { status: 201 });
  } catch (err) {
    return fail(err);
  }
}
