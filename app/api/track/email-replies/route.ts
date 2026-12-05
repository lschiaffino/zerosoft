import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { getCurrentUser, realUserId, type SessionUser } from '@/lib/session';
import { delegatedIdentity } from '@/lib/mcp/identity';
import { limitWrites } from '@/lib/write-limit';
import { canAccessTrackProject, getIssue, getProject } from '@/lib/track-data';
import { isGuest } from '@/lib/track-access';
import { projectWorkspaceId } from '@/lib/track-labels';
import { getRequester, REPLY_MAX, requesterView, sendRequesterReply } from '@/lib/track-email-reply';
import { trackError, unauthorized } from '@/lib/track-http';
import type { TrackProjectRow } from '@/lib/db';
import { getUserById } from '@/lib/db';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const NO_STORE = { 'cache-control': 'private, no-store' };

/**
 * Contestarle por email a quien creó un issue escribiendo a la entrada de
 * email del team (lib/track-email-reply.ts). Ver al remitente: quien ve el
 * issue. Mandar: personas del workspace que ven el issue, no invitadas, y
 * desde la web (un token delegado no le escribe a nadie de afuera).
 */
async function issueFor(user: SessionUser, issueId: string | null | undefined) {
  if (!issueId) return null;
  const issue = await getIssue(issueId);
  const project = issue ? await getProject(issue.project_id) : undefined;
  if (!issue || !project || !(await canAccessTrackProject(project, user.team?.id ?? null, user.id))) return null;
  return { issue, project };
}

async function canReply(user: SessionUser, project: TrackProjectRow): Promise<boolean> {
  if (delegatedIdentity()) return false;
  if (user.role === 'guest') return false;
  const ws = projectWorkspaceId(project);
  return Boolean(ws) && !(await isGuest(ws!, realUserId(user)));
}

/** A quién se le contesta en este issue (null si no vino por email) y si la persona puede contestarle. */
export async function GET(req: NextRequest) {
  const user = await getCurrentUser();
  if (!user) return unauthorized();
  const found = await issueFor(user, req.nextUrl.searchParams.get('issueId'));
  if (!found) return trackError(404, 'not_found');
  const row = await getRequester(found.issue.id);
  const ws = projectWorkspaceId(found.project);
  const requester = row && row.workspace_id === ws ? requesterView(row) : null;
  return NextResponse.json({ requester, canReply: Boolean(requester) && (await canReply(user, found.project)) }, { headers: NO_STORE });
}

const schema = z.object({
  issueId: z.string().trim().min(1).max(64),
  body: z.string().trim().min(1).max(REPLY_MAX),
  /** Uno por respuesta que se escribe en el formulario: un reintento con el mismo no la vuelve a mandar. */
  nonce: z.string().regex(/^[A-Za-z0-9_-]{8,64}$/),
});

/** Manda la respuesta al remitente; queda como comentario de quien la escribió. */
export async function POST(req: NextRequest) {
  if (delegatedIdentity()) return trackError(403, 'web_only');
  const user = await getCurrentUser();
  if (!user) return unauthorized();
  const me = realUserId(user);
  const limited = (await limitWrites('track-email-reply', me, 10, 60)) ?? (await limitWrites('track-email-reply-h', me, 60, 3600));
  if (limited) return limited;
  const parsed = schema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return trackError(400, 'invalid_input');
  const found = await issueFor(user, parsed.data.issueId);
  if (!found) return trackError(404, 'not_found');
  if (!(await canReply(user, found.project))) return trackError(403, 'forbidden');
  const person = await getUserById(me);
  const res = await sendRequesterReply({ issueId: found.issue.id, project: found.project, author: { id: me, name: person?.name ?? null }, body: parsed.data.body, nonce: parsed.data.nonce });
  if (!res.ok) {
    const status = { no_requester: 404, unavailable: 503, send_failed: 502, rate_limited: 429, in_progress: 409 }[res.reason];
    return trackError(status, res.reason);
  }
  return NextResponse.json({ ok: true, commentId: res.commentId }, { status: 201 });
}
