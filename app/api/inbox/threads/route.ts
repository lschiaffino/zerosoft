import { after } from 'next/server';
import { listThreadsPage } from '@/lib/inbox/core';
import { refreshVisible } from '@/lib/inbox/wa-meta';
import { bulkActionSchema, emailBinSchema, removedActionSchema, zeroSchema } from '@/lib/inbox/schemas';
import { binEmailThreads, unbinRestored } from '@/lib/inbox/email-bin';
import { getToZero, zeroCandidates } from '@/lib/inbox/zero';
import { ZERO_VIEWS } from '@/lib/inbox/zero-rules';
import { iJson, withOwnerWs } from '@/lib/inbox/http';
import { internalVersion, loadInternalSet, type InternalSet } from '@/lib/internal-contacts';
import { threadAction } from '@/lib/inbox/send';
import { isInboxView } from '@/lib/inbox/types';
import { ownerRev, versionTag, versioned } from '@/lib/inbox/revisions';
import { purgeThreads, removeThreads, restoreThreads } from '@/lib/inbox/removed';
import { InboxError } from '@/lib/inbox/types';
import { SAME_CHAT_ACTIONS, withInboxSameChatIds } from '@/lib/inbox/same-chat';
import { speedTimer } from '@/lib/speed/collector';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/**
 * Chats de una vista (?view=), una carpeta (?folder=) o una búsqueda (?q=), de todos los números o de uno (?account=).
 * Con ?cursor= (vacío para la primera página) viene paginado: { threads, next, pinned };
 * `next` es el cursor de la página que sigue (null si no hay más) y `pinned`, cuántos
 * fijados vienen adelante en la primera página (no cuentan para ?limit=, hasta 1000).
 * Sin ?cursor=, los primeros ?limit= (300). Con If-None-Match y sin cambios responde 304.
 */
export async function GET(req: Request) {
  // Lo que tarda, en la sección Velocidad de status.zerosoft.ai (lib/speed/).
  const speed = speedTimer('inbox.list');
  return (async () => {
    return withOwnerWs(async (owner, { ws }) => {
      const sp = new URL(req.url).searchParams;
      // "Chats bloqueados": solo con la carpeta abierta con el PIN en este navegador (lib/chat-lock.ts).
      if (sp.get('view') === 'locked') {
        const { chatLockOpen } = await import('@/lib/chat-lock-http');
        if (!(await chatLockOpen(owner))) return iJson({ error: 'locked' }, 423);
      }
      // Sin cambios de la persona desde la última vez (una fila): 304 sin armar la lista. Quién es interno es del
      // workspace (lib/internal-contacts.ts): su versión va primero (el resto se corta si es largo) y lo interno se lee
      // solo si hay que armar la lista.
      const iv = await internalVersion(ws, { inboxOwner: owner });
      return versioned(req, versionTag('l', await ownerRev(owner), `${iv}|${sp.toString()}`), async () => buildList(owner, sp, await loadInternalSet(ws, { inboxOwner: owner })));
    });
  })().finally(speed);
}

async function buildList(owner: string, sp: URLSearchParams, internal: InternalSet) {
  const view = sp.get('view');
  const paged = sp.has('cursor');
  const page = await listThreadsPage(owner, {
    view: isInboxView(view) ? view : 'inbox',
    folderId: sp.get('folder') || undefined,
    q: sp.get('q') ?? '',
    limit: Number(sp.get('limit') ?? (paged ? 60 : 300)) || (paged ? 60 : 300),
    cursor: sp.get('cursor') || null,
    // ?account=: uno de los números de WhatsApp de la persona (la consulta ya va acotada a sus chats).
    accountId: sp.get('account')?.slice(0, 60) || undefined,
    internal,
  });
  const threads = page.threads;
  // Los primeros chats a la vista sin nombre o foto: se piden después de responder (la próxima lista ya los trae).
  const visible =
    paged && sp.get('cursor')
      ? []
      : threads
          .filter((t) => t.channel === 'whatsapp')
          .slice(0, 30)
          .map((t) => t.id);
  if (visible.length) {
    try {
      after(() => refreshVisible(owner, visible).catch(() => null));
    } catch {
      /* fuera de un pedido (tests): lo hace el cron */
    }
  }
  return paged ? { threads, next: page.next, pinned: page.pinned } : { threads };
}

/**
 * La misma acción sobre varios chats (selección múltiple). También sacar de Inbox ('remove'), recuperar
 * ('restore') y borrar del todo uno ya sacado ('purge'; lib/inbox/removed.ts).
 */
export async function POST(req: Request) {
  return withOwnerWs(async (owner, { ws }) => {
    const raw: unknown = await req.json().catch(() => null);
    // Llegar a cero: Hecho a los chats de la vista o carpeta más viejos que el corte (con dryRun, cuántos serían).
    const zero = zeroSchema.safeParse(raw);
    if (zero.success) {
      const { zero: age, view, folder, account, dryRun } = zero.data;
      if (!folder && !ZERO_VIEWS.has(view)) throw new InboxError('invalid_input', 400);
      const scope = { view: folder ? ('inbox' as const) : view, folderId: folder, accountId: account, internal: await loadInternalSet(ws, { inboxOwner: owner }) };
      const res = dryRun ? await zeroCandidates(owner, age, scope) : await getToZero(owner, age, scope);
      return iJson(dryRun ? { n: res.ids.length, more: res.more } : { changed: res.ids, more: res.more });
    }
    const removed = removedActionSchema.safeParse(raw);
    if (removed.success) {
      const { ids, action } = removed.data;
      const run = action === 'remove' ? removeThreads : action === 'restore' ? restoreThreads : purgeThreads;
      const changed = await run(owner, action === 'remove' ? await withInboxSameChatIds(owner, ids) : ids);
      // Un correo que había ido a la papelera o al spam sale de ahí también en Gmail u Outlook.
      if (action === 'restore') await unbinRestored(owner, changed);
      return iJson({ changed });
    }
    // Papelera y spam de correo (# y !): sale de Inbox y se mueve en Gmail u Outlook; los chats de WhatsApp no cambian.
    const bin = emailBinSchema.safeParse(raw);
    if (bin.success) return iJson({ changed: await binEmailThreads(owner, bin.data.ids, bin.data.action) });
    const parsed = bulkActionSchema.safeParse(raw);
    if (!parsed.success) throw new InboxError('invalid_input', 400);
    const { ids, ...action } = parsed.data;
    // El mismo chat en otras cuentas (una fila en la bandeja): leer, Hecho, archivar, posponer y silenciar valen para todas.
    const targets = (SAME_CHAT_ACTIONS as readonly string[]).includes(action.action) ? await withInboxSameChatIds(owner, ids) : ids;
    const changed = await threadAction(owner, targets, action, ids.length > 1 ? 'bulk' : 'app');
    return iJson({ changed: changed.filter((x) => ids.includes(x)) });
  });
}
