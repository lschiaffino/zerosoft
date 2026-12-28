/**
 * Track › revisión de un pull request: lo HTTP que comparten la ruta del PR vinculado a un issue
 * (/api/track/issues/{id}/github/{linkId}/review) y la del PR suelto de la cola de Reviews
 * (/api/track/reviews/{owner}/{repo}/{n}). Cada ruta resuelve antes quién mira y qué PR es; esto valida el cuerpo,
 * limita y llama a lib/track-pr-review.ts con la cuenta de GitHub de la persona en Fleet. Server-only.
 */
import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { invalidBody, trackError } from './track-http';
import { rateLimit } from './rate-limit';
import { PrReviewError, applySuggestion, applySuggestionBatch, loadPrReview, mergePr, replyToThread, setThreadResolved, submitPrReview } from './track-pr-review';
import { MAX_BATCH_SUGGESTIONS, MAX_COMMENT_CHARS, MAX_DRAFT_COMMENTS, isThreadId } from './track-pr-review-core';
import type { SessionUser } from './session';
import type { TrackIssueLink } from './track-github';

const NO_STORE = { 'cache-control': 'private, no-store' };

/** Workspace y persona dueña de la cuenta de GitHub en Fleet (la que actúa, si es una sesión "como"). */
export function reviewOwner(user: SessionUser): { ws: string; person: string } {
  return { ws: user.id, person: (user.actingUser ?? user).id };
}

export function reviewFail(err: unknown): NextResponse {
  if (err instanceof PrReviewError) return trackError(err.status, err.code);
  throw err;
}

const reviewSchema = z.object({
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

const threadSchema = z.discriminatedUnion('action', [
  z.object({ action: z.literal('reply'), commentId: z.number().int().min(1).max(Number.MAX_SAFE_INTEGER), body: z.string().trim().min(1).max(MAX_COMMENT_CHARS) }),
  z.object({ action: z.enum(['resolve', 'unresolve']), threadId: z.string().refine(isThreadId) }),
  z.object({
    action: z.literal('merge'),
    method: z.enum(['merge', 'squash', 'rebase']),
    sha: z.string().regex(/^[0-9a-f]{7,64}$/i).or(z.literal('')).default(''),
  }),
  z.object({
    action: z.literal('apply'),
    commentId: z.number().int().min(1).max(Number.MAX_SAFE_INTEGER),
    sha: z.string().regex(/^[0-9a-f]{7,64}$/i).or(z.literal('')).default(''),
  }),
  z.object({
    action: z.literal('apply-batch'),
    commentIds: z.array(z.number().int().min(1).max(Number.MAX_SAFE_INTEGER)).min(1).max(MAX_BATCH_SUGGESTIONS),
    // La cabeza revisada es obligatoria: el commit de la tanda sale de ella.
    sha: z.string().regex(/^[0-9a-f]{7,64}$/i),
  }),
]);

/** El PR para revisar: cabecera, diff, reviews y comentarios en líneas (código privado: nunca se cachea). */
export async function reviewGet(user: SessionUser, linkOf: () => Promise<TrackIssueLink>): Promise<NextResponse> {
  try {
    const link = await linkOf();
    const { ws, person } = reviewOwner(user);
    return NextResponse.json(await loadPrReview(ws, person, link), { headers: NO_STORE });
  } catch (err) {
    return reviewFail(err);
  }
}

/** Envía la review a GitHub como la persona: aprobar, pedir cambios o comentar, con comentarios en líneas. */
export async function reviewPost(req: NextRequest, user: SessionUser, linkOf: () => Promise<TrackIssueLink>): Promise<NextResponse> {
  const parsed = reviewSchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return invalidBody(parsed.error);
  const { ws, person } = reviewOwner(user);
  const limited = await rateLimit(`track-pr-review:${person}`, 30, 60);
  if (!limited.ok) return trackError(429, 'rate_limited');
  try {
    const link = await linkOf();
    return NextResponse.json(await submitPrReview(ws, person, link, parsed.data), { status: 201 });
  } catch (err) {
    return reviewFail(err);
  }
}

/**
 * Un hilo de comentarios del PR, como la persona: responderlo (sale enseguida) o resolverlo y reabrirlo. También
 * mergear el PR (action merge) con la forma elegida, solo si la cabeza sigue siendo la que se revisó, y aplicar el
 * cambio sugerido de un comentario (action apply) o una tanda de varios (action apply-batch): un commit en la rama del PR.
 */
export async function reviewPatch(req: NextRequest, user: SessionUser, linkOf: () => Promise<TrackIssueLink>): Promise<NextResponse> {
  const parsed = threadSchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return invalidBody(parsed.error);
  const { ws, person } = reviewOwner(user);
  const limited = await rateLimit(`track-pr-review:${person}`, 30, 60);
  if (!limited.ok) return trackError(429, 'rate_limited');
  try {
    const link = await linkOf();
    const input = parsed.data;
    if (input.action === 'merge') {
      return NextResponse.json(await mergePr(ws, person, link, { method: input.method, sha: input.sha }));
    }
    if (input.action === 'apply-batch') {
      return NextResponse.json(await applySuggestionBatch(ws, person, link, { commentIds: input.commentIds, sha: input.sha }));
    }
    if (input.action === 'apply') {
      return NextResponse.json(await applySuggestion(ws, person, link, { commentId: input.commentId, sha: input.sha }));
    }
    if (input.action === 'reply') {
      return NextResponse.json({ comment: await replyToThread(ws, person, link, input.commentId, input.body) }, { status: 201 });
    }
    return NextResponse.json({ thread: await setThreadResolved(ws, person, link, input.threadId, input.action === 'resolve') });
  } catch (err) {
    return reviewFail(err);
  }
}
