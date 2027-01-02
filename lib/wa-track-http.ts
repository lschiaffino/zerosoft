/**
 * Lo común de las rutas de Track de un chat de WhatsApp (Lines: /api/groups/chats/[id]/track, Inbox:
 * /api/inbox/threads/[id]/track): GET lista los issues vinculados, POST { projectId, title } crea uno o
 * { identifier } vincula uno existente, DELETE ?requestId= saca el vínculo. Quien llama ya comprobó que la persona
 * ve el chat; acá solo se arma la respuesta (lib/wa-track.ts).
 */
import { NextResponse } from 'next/server';
import type { SessionUser } from './session';
import { userCanUseApp } from './workspace';
import { canSeeRecord, sessionScope } from './crm-visibility';
import { CustomerRequestError } from './track-customers';
import { createIssueFromWaChat, linkWaChatToIssue, unlinkWaIssue, waLinkedIssues, WaTrackError, type WaChatRef } from './wa-track';

const NO_STORE = { 'cache-control': 'private, no-store' };
const json = (body: unknown, status = 200) => NextResponse.json(body, { status, headers: NO_STORE });

/** El contacto y la empresa del CRM vinculados al chat, solo los que la persona ve (sin la app CRM, ninguno). */
export async function visibleCrmRefs(
  user: SessionUser,
  ws: string,
  refs: { contactId: string | null; companyId: string | null },
): Promise<{ contactId: string | null; companyId: string | null }> {
  if (!userCanUseApp(user, 'crm') || (!refs.contactId && !refs.companyId)) return { contactId: null, companyId: null };
  const scope = await sessionScope(user);
  return {
    contactId: refs.contactId && (await canSeeRecord(ws, 'crm_contacts', refs.contactId, scope)) ? refs.contactId : null,
    companyId: refs.companyId && (await canSeeRecord(ws, 'crm_companies', refs.companyId, scope)) ? refs.companyId : null,
  };
}

export async function waTrackHandler(
  req: Request,
  args: { user: SessionUser; personId: string; href: string; loadChat: () => Promise<WaChatRef> },
): Promise<NextResponse> {
  // Sin la app Track la sección no se muestra (el panel la esconde con este 403).
  if (!userCanUseApp(args.user, 'track')) return json({ error: 'no_track' }, 403);
  const scope = { teamId: args.user.team?.id ?? null, ownerId: args.user.id };
  if (req.method === 'GET') return json({ issues: await waLinkedIssues(args.href, scope) });
  if (req.method === 'DELETE') {
    const requestId = (new URL(req.url).searchParams.get('requestId') ?? '').slice(0, 100);
    if (!requestId) return json({ error: 'invalid_input' }, 400);
    return (await unlinkWaIssue(args.href, requestId, scope)) ? json({ issues: await waLinkedIssues(args.href, scope) }) : json({ error: 'not_found' }, 404);
  }
  const body = (await req.json().catch(() => null)) as Record<string, unknown> | null;
  if (!body) return json({ error: 'invalid_input' }, 400);
  const base = { ...scope, personId: args.personId };
  try {
    const issue =
      typeof body.identifier === 'string'
        ? await linkWaChatToIssue({ ...base, chat: await args.loadChat(), identifier: body.identifier })
        : typeof body.projectId === 'string' && typeof body.title === 'string'
          ? await createIssueFromWaChat({ ...base, chat: await args.loadChat(), projectId: body.projectId, title: body.title })
          : null;
    if (!issue) return json({ error: 'invalid_input' }, 400);
    return json({ issue, issues: await waLinkedIssues(args.href, scope) }, 201);
  } catch (err) {
    if (err instanceof WaTrackError) return json({ error: err.code }, err.status);
    if (err instanceof CustomerRequestError) return json({ error: err.message }, 400);
    throw err;
  }
}
