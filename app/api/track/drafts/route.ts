import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { getCurrentUser, realUserId } from '@/lib/session';
import { canAccessTrackProject, getIssue, getProject } from '@/lib/track-data';
import { deleteDraft, draftDataFromIssue, draftHasContent, draftScope, listDrafts, saveDraft } from '@/lib/track-drafts';
import { invalidBody, notFound, unauthorized } from '@/lib/track-http';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/**
 * Borradores de issues de la persona (lib/track-drafts), como los de Linear:
 * GET la lista del workspace, POST guarda uno (con `id` lo actualiza) o copia
 * un issue como borrador (`fromIssueId`), DELETE ?id= lo borra. Una sola ruta
 * estática: el id va en el cuerpo o en la query.
 */
const schema = z.union([
  z.object({
    id: z.string().min(1).max(64).nullish(),
    data: z.record(z.string(), z.unknown()).refine((d) => JSON.stringify(d).length <= 120_000, { message: 'too_large' }),
  }),
  z.object({ fromIssueId: z.string().min(1).max(64) }),
]);

export async function GET() {
  const user = await getCurrentUser();
  if (!user) return unauthorized();
  return NextResponse.json({ rows: await listDrafts(realUserId(user), draftScope(user)) });
}

export async function POST(req: NextRequest) {
  const user = await getCurrentUser();
  if (!user) return unauthorized();
  const parsed = schema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return invalidBody(parsed.error);
  const me = realUserId(user);
  const scope = draftScope(user);
  if ('fromIssueId' in parsed.data) {
    const issue = await getIssue(parsed.data.fromIssueId);
    const project = issue ? await getProject(issue.project_id) : undefined;
    if (!issue || !project || !(await canAccessTrackProject(project, user.team?.id ?? null, user.id))) return notFound();
    return NextResponse.json(await saveDraft(me, scope, draftDataFromIssue(issue)), { status: 201 });
  }
  const { id, data } = parsed.data;
  const title = typeof data.title === 'string' ? data.title : '';
  const description = typeof data.description === 'string' ? data.description : '';
  if (!draftHasContent({ title, description })) return NextResponse.json({ error: 'empty_draft' }, { status: 400 });
  // Con un id ajeno o que ya no existe, saveDraft crea uno nuevo: 201 si se creó, 200 si se actualizó el mismo.
  const draft = await saveDraft(me, scope, data, id ?? null);
  return NextResponse.json(draft, { status: id && draft.id === id ? 200 : 201 });
}

export async function DELETE(req: NextRequest) {
  const user = await getCurrentUser();
  if (!user) return unauthorized();
  const id = req.nextUrl.searchParams.get('id') ?? '';
  return (await deleteDraft(id, realUserId(user))) ? NextResponse.json({ ok: true }) : notFound();
}
