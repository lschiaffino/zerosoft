import { NextResponse } from 'next/server';
import { getChat, getChatRow, listMembers, type ChatPatch } from '@/lib/groups';
import { chatGuard, groupsError, groupsSession, handleGroupsError, pageLocale, readJson, strArr } from '@/lib/groups-http';
import { maskChat, maskMember, scopeChatCrmRef } from '@/lib/groups-access';
import { patchChatAs, removeChatAs } from '@/lib/groups-chat-ops';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

type Ctx = { params: Promise<{ id: string }> };

const SHARED = ['media', 'docs', 'links', 'starred', 'notes'] as const;

/**
 * El chat y sus miembros. Para el panel del chat: ?shared=media|docs|links|starred|notes (lo compartido, los
 * destacados y las notas internas, como la info de WhatsApp) y ?part=deals (los negocios del CRM del contacto o la
 * empresa vinculados, con la visibilidad del CRM de quien mira) y ?part=ai (si hay IA para la pestaña AI).
 * ?part=page: todo lo que muestra el chat abierto, lo mismo que la página /app/lines/inbox/[id] (lib/groups-page.ts),
 * para abrirlo desde la lista sin pedir la página entera (components/groups/ClientChat.tsx).
 */
export async function GET(req: Request, ctx: Ctx) {
  const s = await groupsSession();
  if (s instanceof NextResponse) return s;
  const id = (await ctx.params).id;
  const guard = await chatGuard(s, id);
  if (guard instanceof NextResponse) return guard;
  // Un chat que quien mira bloqueó se abre solo con la carpeta abierta con su PIN (lib/chat-lock.ts).
  const { chatLockBlocks } = await import('@/lib/chat-lock-http');
  if (await chatLockBlocks('lines', s.me, id)) return groupsError(423, 'locked');
  const params = new URL(req.url).searchParams;
  const shared = params.get('shared');
  if (shared) {
    if (!(SHARED as readonly string[]).includes(shared)) return groupsError(400, 'invalid_kind');
    try {
      const { sharedContent } = await import('@/lib/groups-person');
      const items = await sharedContent(guard.viewer, id, shared as (typeof SHARED)[number]);
      return NextResponse.json({ items });
    } catch (err) {
      return handleGroupsError(err);
    }
  }
  if (params.get('part') === 'page') {
    const [{ loadChatPage }, { timeServer }] = await Promise.all([import('@/lib/groups-page'), import('@/lib/speed/collector')]);
    // La misma medida que la página del chat (sección Velocidad de status.zerosoft.ai).
    const data = await timeServer('lines.open', () => loadChatPage(s.user, id));
    if (!data) return groupsError(404, 'not_found');
    return NextResponse.json(data, { headers: { 'cache-control': 'private, no-store' } });
  }
  // La pestaña AI: si hay IA (sin llamar a ningún modelo). La pide quien ve el chat.
  if (params.get('part') === 'ai') {
    const { linesAiState } = await import('@/lib/groups-insights');
    return NextResponse.json({ ai: guard.viewer.noAi ? 'blocked' : await linesAiState() });
  }
  if (params.get('part') === 'deals') {
    try {
      const { chatCrmDeals } = await import('@/lib/groups-crm-deals');
      return NextResponse.json({ deals: await chatCrmDeals(s.user, s.ws, id) });
    } catch (err) {
      return handleGroupsError(err);
    }
  }
  const [chat, row] = await Promise.all([getChat(s.ws, id, pageLocale(req)), getChatRow(s.ws, id)]);
  if (!chat || !row) return groupsError(404, 'not_found');
  const { withSameChatLines } = await import('@/lib/groups-same-chat');
  // El contacto o la empresa del CRM vinculados, solo si quien mira los ve en el CRM.
  const shown = await scopeChatCrmRef(guard.viewer, maskChat(guard.viewer, await withSameChatLines(s.ws, guard.viewer, row, chat)));
  return NextResponse.json({ chat: shown, members: (await listMembers(s.ws, id)).map((m) => maskMember(guard.viewer, m, id)) });
}

/** Renombrar (también en WhatsApp si es grupo), asignar a persona o equipo, cerrar, fijar, Favoritos, VIP (vip), etiquetas, propiedades, CRM, agente, leído o no leído, archivar, posponer, carpeta propia (folderId) y carpeta del equipo (teamFolderId; null la saca). */
export async function PATCH(req: Request, ctx: Ctx) {
  const s = await groupsSession({ write: true });
  if (s instanceof NextResponse) return s;
  const id = (await ctx.params).id;
  const guard = await chatGuard(s, id);
  if (guard instanceof NextResponse) return guard;
  const b = await readJson(req);
  const patch: ChatPatch = {};
  if (typeof b.name === 'string') patch.name = b.name;
  if (typeof b.description === 'string') patch.description = b.description;
  if (b.assignedTo === null || typeof b.assignedTo === 'string') patch.assignedTo = (b.assignedTo as string | null) || null;
  if (b.assignedTeamId === null || typeof b.assignedTeamId === 'string') patch.assignedTeamId = (b.assignedTeamId as string | null) || null;
  if (typeof b.pinned === 'boolean') patch.pinned = b.pinned;
  if (typeof b.favorite === 'boolean') patch.favorite = b.favorite;
  if (b.status === 'open' || b.status === 'closed') patch.status = b.status;
  if (b.crmContactId === null || typeof b.crmContactId === 'string') patch.crmContactId = (b.crmContactId as string | null) || null;
  if (b.crmCompanyId === null || typeof b.crmCompanyId === 'string') patch.crmCompanyId = (b.crmCompanyId as string | null) || null;
  // Vincular el chat a un contacto o una empresa del CRM: solo uno que la persona ve (el mismo error que uno que no existe).
  if (patch.crmContactId || patch.crmCompanyId) {
    const { canSeeRecord, sessionScope } = await import('@/lib/crm-visibility');
    const scope = await sessionScope(s.user);
    // Un invitado no ve el CRM: no vincula nada.
    const guest = s.user.role === 'guest';
    if (patch.crmContactId && (guest || !(await canSeeRecord(s.ws, 'crm_contacts', patch.crmContactId, scope)))) return groupsError(400, 'invalid_contact');
    if (patch.crmCompanyId && (guest || !(await canSeeRecord(s.ws, 'crm_companies', patch.crmCompanyId, scope)))) return groupsError(400, 'invalid_company');
  }
  if (b.agentId === null || typeof b.agentId === 'string') patch.agentId = (b.agentId as string | null) || null;
  if (b.properties && typeof b.properties === 'object' && !Array.isArray(b.properties)) patch.properties = b.properties as Record<string, unknown>;
  if (Array.isArray(b.labelIds)) patch.labelIds = strArr(b.labelIds, 20);
  if (typeof b.read === 'boolean') patch.read = b.read;
  if (typeof b.flagged === 'boolean') patch.flagged = b.flagged;
  if (typeof b.muted === 'boolean') patch.muted = b.muted;
  if (b.mutedUntil === null || typeof b.mutedUntil === 'string') patch.mutedUntil = b.mutedUntil as string | null;
  if (typeof b.archived === 'boolean') patch.archived = b.archived;
  if (typeof b.keepArchived === 'boolean') patch.keepArchived = b.keepArchived;
  if (b.snoozedUntil === null || typeof b.snoozedUntil === 'string') patch.snoozedUntil = (b.snoozedUntil as string | null) || null;
  if (typeof b.hidden === 'boolean') patch.hidden = b.hidden;
  try {
    // folderId es solo la carpeta propia: una del equipo es 404 (esa va por teamFolderId).
    if (b.folderId === null || typeof b.folderId === 'string') {
      const { folderKindOf, moveChatsToFolder } = await import('@/lib/groups-lines');
      const to = (b.folderId as string | null) || null;
      if (to && (await folderKindOf(s.ws, s.me, to)) !== 'personal') return groupsError(404, 'not_found');
      await moveChatsToFolder(s.ws, guard.viewer, [id], to);
    }
    // La carpeta del equipo (la misma para todos): la cambia cualquiera que puede editar el chat.
    if (b.teamFolderId === null || typeof b.teamFolderId === 'string') {
      const { folderKindOf, moveChatsToFolder } = await import('@/lib/groups-lines');
      const to = (b.teamFolderId as string | null) || null;
      if (to && (await folderKindOf(s.ws, s.me, to)) !== 'team') return groupsError(404, 'not_found');
      await moveChatsToFolder(s.ws, guard.viewer, [id], to, { kind: 'team' });
    }
    // VIP es la persona del chat 1:1 (su teléfono), no el chat: vale en todas las líneas.
    if (typeof b.vip === 'boolean') {
      const { setChatVip } = await import('@/lib/groups-vip');
      await setChatVip(s.ws, s.me, id, b.vip);
    }
    const after = await patchChatAs(s.ws, { id: s.me }, id, patch);
    // El mismo chat en otras líneas: leer, archivar, posponer, cerrar, silenciar o eliminar vale para todas.
    const { SAME_CHAT_PATCH_KEYS, withSameChatIds } = await import('@/lib/groups-same-chat');
    const shared: ChatPatch = {};
    for (const k of SAME_CHAT_PATCH_KEYS) if (patch[k] !== undefined) Object.assign(shared, { [k]: patch[k] });
    if (patch.read === true) shared.read = true;
    if (Object.keys(shared).length) {
      for (const other of (await withSameChatIds(s.ws, guard.viewer, [id])).filter((x) => x !== id)) {
        await patchChatAs(s.ws, { id: s.me }, other, shared).catch(() => null);
      }
    }
    // La carpeta personal es de quien pide: la respuesta lleva la suya, y la del equipo.
    const { chatFoldersFor, teamFoldersFor } = await import('@/lib/groups-lines');
    const mine = (await chatFoldersFor(s.ws, guard.viewer.me, [id])).get(id) ?? null;
    const team = (await teamFoldersFor(s.ws, [id])).get(id) ?? null;
    return NextResponse.json(await scopeChatCrmRef(guard.viewer, maskChat(guard.viewer, { ...after, folderId: mine, teamFolderId: team })));
  } catch (err) {
    return handleGroupsError(err);
  }
}

/**
 * { action: 'block' | 'unblock' }: bloquear o desbloquear en WhatsApp al contacto de un chat 1:1.
 * { action: 'clear', keepStarred?: boolean }: "Vaciar chat" (lib/groups-clear.ts): borra los mensajes para todo el
 * equipo, así que es de admins, como quitar el chat; con keepStarred se quedan los destacados.
 * { action: 'importOlder' }: trae del teléfono los mensajes anteriores a lo importado.
 * { action: 'loadOlder' }: "Cargar mensajes anteriores": lo que guardó el gateway y, si no hay más, el teléfono.
 * { action: 'fetchMissing' }: "Traer mensajes que faltan": le pide al teléfono lo anterior a los huecos y al último
 * mensaje (lib/wa-history-gaps.ts, refreshChatHistory); { action: 'fetchMissingStatus' } dice cómo va.
 * { action: 'fetchMissing', auto: true }: lo pide la pantalla al abrir un chat con la marca de mensajes que WhatsApp no
 * pudo entregar; responde 200 igual si no sale (topes, sin huecos).
 */
export async function POST(req: Request, ctx: Ctx) {
  const s = await groupsSession({ write: true });
  if (s instanceof NextResponse) return s;
  const id = (await ctx.params).id;
  const guard = await chatGuard(s, id);
  if (guard instanceof NextResponse) return guard;
  const b = (await req.json().catch(() => ({}))) as { action?: string; auto?: unknown; keepStarred?: unknown };
  if (b.action === 'clear') {
    if (!s.isAdmin) return groupsError(403, 'forbidden');
    const { clearChatAs } = await import('@/lib/groups-chat-ops');
    const out = await clearChatAs(s.ws, { id: s.me }, id, { keepStarred: b.keepStarred === true });
    return out ? NextResponse.json({ ok: true, removed: out.removed }) : groupsError(404, 'not_found');
  }
  if (b.action === 'block' || b.action === 'unblock') {
    // "Bloquear a X" / "Desbloquear" en la info del chat 1:1: en WhatsApp, por el adaptador de la línea.
    try {
      const { setChatBlocked } = await import('@/lib/groups-block');
      const chat = await setChatBlocked(s.ws, id, b.action === 'block');
      return NextResponse.json(await scopeChatCrmRef(guard.viewer, maskChat(guard.viewer, chat)));
    } catch (err) {
      return handleGroupsError(err);
    }
  }
  if (b.action === 'fetchMissing' && b.auto !== true) {
    // "Traer mensajes que faltan" a mano: anclas exactas alrededor de los huecos y antes del último mensaje.
    try {
      const { requestRefresh, refreshResponse } = await import('@/lib/wa-history-gaps');
      const out = await requestRefresh('lines', s.ws, id);
      if (!out) return groupsError(404, 'not_found');
      const r = refreshResponse(out);
      return NextResponse.json(r.body, { status: r.status });
    } catch (err) {
      return handleGroupsError(err);
    }
  }
  if (b.action === 'fetchMissingStatus') {
    // Cómo va el último "Traer mensajes que faltan" del chat (cuántos trajo, si el teléfono respondió).
    try {
      const { requestRefreshStatus } = await import('@/lib/wa-history-gaps');
      const st = await requestRefreshStatus('lines', s.ws, id);
      if (!st) return groupsError(404, 'not_found');
      return NextResponse.json(st);
    } catch (err) {
      return handleGroupsError(err);
    }
  }
  if (b.action === 'fetchMissing') {
    try {
      const { requestChatHistory, historyResponse } = await import('@/lib/wa-history-gaps');
      const out = await requestChatHistory('lines', s.ws, id, { auto: b.auto === true });
      if (!out) return groupsError(404, 'not_found');
      const r = historyResponse(out, b.auto === true);
      return NextResponse.json(r.body, { status: r.status });
    } catch (err) {
      return handleGroupsError(err);
    }
  }
  if (b.action === 'loadOlder') {
    // "Cargar mensajes anteriores": primero lo que guardó el gateway (la importación trae los últimos N); si no hay
    // más ahí, se le pide al teléfono (lib/wa-history-gaps.ts). Solo quien ve el chat (chatGuard, arriba).
    try {
      const { importOlder } = await import('@/lib/groups-import');
      const stored = await importOlder(s.ws, id).catch(() => ({ added: 0, done: true }));
      if (stored.added > 0) return NextResponse.json({ ok: true, delivered: stored.added, pending: false });
      const { requestOlderHistory, olderResponse } = await import('@/lib/wa-history-gaps');
      const out = await requestOlderHistory('lines', s.ws, id);
      if (!out) return groupsError(404, 'not_found');
      const r = olderResponse(out);
      return NextResponse.json(r.body, { status: r.status });
    } catch (err) {
      return handleGroupsError(err);
    }
  }
  if (b.action !== 'importOlder') return groupsError(400, 'invalid_action');
  try {
    const { importOlder } = await import('@/lib/groups-import');
    return NextResponse.json(await importOlder(s.ws, id));
  } catch (err) {
    return handleGroupsError(err);
  }
}

export async function DELETE(_req: Request, ctx: Ctx) {
  // Quitar un chat de Groups (con su historial) es de admins, como los números (docs/permissions.md).
  const s = await groupsSession({ write: true, admin: true });
  if (s instanceof NextResponse) return s;
  const id = (await ctx.params).id;
  const guard = await chatGuard(s, id);
  if (guard instanceof NextResponse) return guard;
  const ok = await removeChatAs(s.ws, { id: s.me }, id);
  return ok ? NextResponse.json({ ok: true }) : groupsError(404, 'not_found');
}
