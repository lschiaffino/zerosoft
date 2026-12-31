import { NextRequest } from 'next/server';
import { issueAccess } from '@/lib/track-triage-http';
import { prLinkOf } from '@/lib/track-pr-review';
import { reviewGet, reviewPatch, reviewPost } from '@/lib/track-pr-review-http';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** El PR vinculado para revisar: cabecera, diff, reviews y comentarios en líneas (código privado: nunca se cachea). */
export async function GET(_req: NextRequest, props: { params: Promise<{ id: string; linkId: string }> }) {
  const { id, linkId } = await props.params;
  const a = await issueAccess(id);
  if (!a.ok) return a.res;
  return reviewGet(a.user, () => prLinkOf(a.issue.id, linkId));
}

/** Envía la review a GitHub como la persona (su cuenta de Fleet): aprobar, pedir cambios o comentar, con comentarios en líneas. */
export async function POST(req: NextRequest, props: { params: Promise<{ id: string; linkId: string }> }) {
  const { id, linkId } = await props.params;
  const a = await issueAccess(id);
  if (!a.ok) return a.res;
  return reviewPost(req, a.user, () => prLinkOf(a.issue.id, linkId));
}

/**
 * Un hilo de comentarios del PR, como la persona: responderlo o resolverlo y reabrirlo; mergear el PR y aplicar
 * cambios sugeridos (uno o una tanda). Ver reviewPatch.
 */
export async function PATCH(req: NextRequest, props: { params: Promise<{ id: string; linkId: string }> }) {
  const { id, linkId } = await props.params;
  const a = await issueAccess(id);
  if (!a.ok) return a.res;
  return reviewPatch(req, a.user, () => prLinkOf(a.issue.id, linkId));
}
