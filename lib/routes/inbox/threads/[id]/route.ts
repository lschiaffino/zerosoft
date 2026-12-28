import { after } from 'next/server';
import {
  getAccount,
  getThread,
  getThreadRow,
  listMessages,
  listPinnedMessages,
  listScheduled,
  presenceOf,
  renameThread,
  saveDraft,
  saveNotes,
  type ThreadAction,
  type ThreadRow,
} from '@/lib/inbox/core';
import { iJson, parseBody, withOwner, withOwnerWs } from '@/lib/inbox/http';
import { internalVersion, isInternalHandle, loadInternalSet } from '@/lib/internal-contacts';
import { threadPatchSchema } from '@/lib/inbox/schemas';
import { threadAction } from '@/lib/inbox/send';
import { stopReplied } from '@/lib/inbox/schedule';
import { markChatReadOnWhatsapp } from '@/lib/inbox/wa-actions';
import { noteThreadPicture, refreshStaleInfo, waDetails } from '@/lib/inbox/wa-meta';
import { waProviderFor } from '@/lib/inbox/whatsapp';
import { refreshPrivacyIfStale } from '@/lib/wa-privacy';
import { cardPhones, dmPerson, refreshDmPictureSoon, refreshPicturesSoon } from '@/lib/wa-contact-pictures';
import { inboxScope } from '@/lib/inbox/wa-names';
import { versionTag, versioned } from '@/lib/inbox/revisions';
import { purgeThreads, removeThreads } from '@/lib/inbox/removed';
import { clearThreads } from '@/lib/inbox/clear';
import { InboxError } from '@/lib/inbox/types';
import { SAME_CHAT_ACTIONS, inboxLineRefs, inboxSiblingsByKey, threadKey, withInboxSameChatIds } from '@/lib/inbox/same-chat';
import { getDb } from '@/lib/db';
import { recordSpeed } from '@/lib/speed/collector';
import { mergedUnread, type ChatLineRef } from '@/lib/same-chat';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

type Ctx = { params: Promise<{ id: string }> };

/** Lo que hace falta del chat para la versión y para saber qué armar: una fila por clave primaria. */
type ThreadKey = Pick<ThreadRow, 'id' | 'channel' | 'kind' | 'handle' | 'external_id' | 'account_id' | 'info_at' | 'removed_at' | 'presence' | 'presence_at'> & { rev: number };

/** Desde cuánto se anota una apertura en los logs (la pantalla consulta el chat abierto cada pocos segundos). */
const SLOW_MS = 300;

/**
 * Tiempos de cada paso de abrir un chat, en los logs del servidor, solo si tardó (solo duraciones: ni ids, ni
 * teléfonos, ni nombres, ni textos). Cada paso dice en qué momento terminó, desde que llegó el pedido.
 */
function stepTimer() {
  const t0 = performance.now();
  const steps: Record<string, number> = {};
  return {
    async step<T>(name: string, p: Promise<T>): Promise<T> {
      try {
        return await p;
      } finally {
        steps[name] = Math.round(performance.now() - t0);
      }
    },
    elapsed: () => performance.now() - t0,
    log(kind: string) {
      const total = Math.round(performance.now() - t0);
      if (total < SLOW_MS) return;
      console.log(`[inbox-open] ${kind} total=${total}ms ${Object.entries(steps).map(([k, v]) => `${k}@${v}ms`).join(' ')}`);
    },
  };
}

/**
 * El chat con sus últimos mensajes, los envíos programados y (WhatsApp) la info del contacto o del grupo.
 * ?around=<mensaje> trae desde un poco antes de ese mensaje (ir desde la búsqueda). `cursor` sirve para
 * pedir los anteriores (GET …/messages?before=). Con If-None-Match y sin cambios responde 304.
 *
 * En Turso cada consulta es una ida y vuelta: lo que no depende entre sí va junto. La versión sale de dos idas (el
 * chat y lo interno juntos, después las otras cuentas del chat) y el chat se arma en una tanda.
 */
export async function GET(req: Request, ctx: Ctx) {
  const { id } = await ctx.params;
  return withOwnerWs(async (owner, { ws }) => {
    const timer = stepTimer();
    const around = new URL(req.url).searchParams.get('around')?.slice(0, 60) || undefined;
    // Sin cambios desde la última vez: 304 sin armar el chat. Quién es interno es del workspace
    // (lib/internal-contacts.ts): su versión va primero; lo interno se lee solo si hay que armar el chat.
    // Un chat que la persona bloqueó se abre solo con la carpeta abierta con su PIN (lib/chat-lock.ts): se mira
    // en la misma tanda que la versión, sin sumar una ida.
    const { chatLockBlocks } = await import('@/lib/chat-lock-http');
    const [key, iv, blocked] = await Promise.all([
      timer.step('key', getDb().prepare('SELECT id, rev, channel, kind, handle, external_id, account_id, info_at, removed_at, presence, presence_at FROM inbox_threads WHERE id = ? AND owner_id = ?').get(id, owner) as Promise<ThreadKey | undefined>),
      timer.step('internalVersion', internalVersion(ws, { inboxOwner: owner })),
      chatLockBlocks('inbox', owner, id),
    ]);
    // No existe o no es de la persona: el 404 de siempre.
    if (!key) await getThreadRow(owner, id);
    if (blocked) return iJson({ error: 'locked' }, 423);
    // El mismo chat en otras cuentas: un mensaje en cualquiera cambia la conversación (y su versión).
    const siblings = key ? ((await timer.step('siblings', inboxSiblingsByKey(owner, [key]))).get(threadKey(key)) ?? []) : [];
    const others = siblings.filter((s) => s.id !== id).sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
    const extraRev = others.map((s) => `,${s.id}=${Number(s.rev ?? 0)}`).join('');
    // La presencia que se muestra depende del reloj (escribiendo 25 s, en línea 5 min: presenceOf) y no sube la
    // versión al vencer: va en la etiqueta, así "Escribiendo…" pasa a "en línea" (o se apaga) en la consulta siguiente.
    const shown = key ? presenceOf(key) : '';
    const tag = versionTag('t', Number(key?.rev ?? 0), `${iv},${id},${around ?? ''}${extraRev}${shown ? `,p=${shown}` : ''}`);
    const res = await versioned(req, tag, () => buildDetail(owner, ws, key!, inboxLineRefs(siblings), around, timer));
    timer.log(res.status === 304 ? '304' : 'build');
    // Velocidad (lib/speed/): abrir el chat, no las relecturas de fondo (esas traen If-None-Match).
    if (!req.headers.get('if-none-match')) recordSpeed('inbox.open', timer.elapsed());
    return res;
  });
}

async function buildDetail(owner: string, ws: string, key: ThreadKey, lines: ChatLineRef[], around: string | undefined, timer: ReturnType<typeof stepTimer>) {
  const id = key.id;
  const whatsapp = key.channel === 'whatsapp';
  // Lo interno (del workspace) se lee a la vez que el chat; el chat y los participantes lo usan cuando llega.
  const internalP = timer.step('internal', loadInternalSet(ws, { inboxOwner: owner }));
  internalP.catch(() => null);
  // Primera vez que se abre un chat de WhatsApp sin datos: nombre, foto e integrantes antes de mostrarlo.
  if (whatsapp && !key.info_at && !key.removed_at) {
    const account = await getAccount(owner, key.account_id);
    await timer.step(
      'refreshInfo',
      refreshStaleInfo(account, {
        ids: [id],
        limit: 1,
        deadline: Date.now() + 4000,
      }).catch(() => 0),
    );
  }
  const rowP = timer.step('row', getThreadRow(owner, id));
  const accountP = whatsapp ? timer.step('account', getAccount(owner, key.account_id)) : Promise.resolve(null);
  const [row, account, internal, one, page, scheduled, wa, pinned] = await Promise.all([
    rowP,
    accountP,
    internalP,
    timer.step('thread', getThread(owner, id, internalP)),
    timer.step('messages', listMessages(owner, id, { around })),
    // "Cancelar si responde": si ya respondió, lo que se cancela no aparece abajo de la conversación.
    timer.step('scheduled', stopReplied(new Date(), { owner, threadId: id }).catch(() => 0).then(() => listScheduled(owner, id))),
    timer.step(
      'wa',
      Promise.all([rowP, accountP]).then(([r, a]) => (a ? waDetails(owner, r, a) : null)),
    ),
    // Los fijados (como en WhatsApp): la franja de arriba del chat, aunque sean más viejos que la página.
    whatsapp ? timer.step('pinned', listPinnedMessages(owner, id)) : Promise.resolve(undefined),
  ]);
  const thread = lines.length ? { ...one, lines, unread: mergedUnread(one.kind, lines) } : one;
  // Los participantes internos (del equipo o de la empresa): "Interno" en la lista y al lado de lo que escriben.
  if (wa) for (const p of wa.participants) if (!p.me && isInternalHandle(internal, p.phone)) p.internal = true;
  // Las confirmaciones de lectura de la cuenta: si el dato tiene más de un día, se relee después de responder.
  if (account?.status === 'connected') await refreshPrivacyIfStale('inbox', account, () => waProviderFor(account));
  // Las personas de las tarjetas de contacto (vCard) en la pantalla: sus fotos, como en WhatsApp.
  const cards = cardPhones(page.messages.map((m) => m.meta?.contacts));
  // Grupo: las fotos de perfil de quienes escriben (los de la pantalla primero) y del resto, después de responder.
  if (account?.status === 'connected' && wa && row.kind === 'group') {
    const senders = page.messages
      .filter((m) => !m.fromMe)
      .map((m) => m.senderHandle)
      .reverse();
    const phones = [...cards, ...senders, ...wa.participants.filter((p) => !p.me).map((p) => p.phone)];
    await refreshPicturesSoon(inboxScope(account), () => waProviderFor(account), phones);
  }
  // 1:1: la foto de la persona (copia nuestra) si todavía no hay o venció, después de responder. Antes solo
  // llegaba con el historial o con los datos del chat, y si ahí no venía (o el pedido falló) quedaban las iniciales.
  // De paso, las de las tarjetas de contacto que están en la pantalla.
  if (account?.status === 'connected' && row.kind === 'dm') {
    await refreshDmPictureSoon(inboxScope(account), () => waProviderFor(account), dmPerson(row.handle, row.external_id), {
      chatPicture: row.avatar_url,
      onChange: () => noteThreadPicture(row),
      alsoPhones: cards,
    });
  }
  return {
    thread,
    messages: page.messages,
    more: page.more,
    cursor: page.cursor,
    scheduled,
    notes: row.notes,
    wa,
    ...(row.channel === 'whatsapp' ? { pinned } : {}),
  };
}

/** Acción (Hecho, posponer, fijar…), borrador, notas, nombre o vaciar el chat. */
export async function PATCH(req: Request, ctx: Ctx) {
  const { id } = await ctx.params;
  return withOwnerWs(async (owner, { ws }) => {
    const body = await parseBody(req, threadPatchSchema);
    if ('draft' in body) await saveDraft(owner, id, body.draft);
    else if ('notes' in body) await saveNotes(owner, id, body.notes);
    else if ('title' in body) await renameThread(owner, id, body.title);
    // Vaciar chat: el mismo chat en otras cuentas también (la bandeja lo muestra una vez).
    else if ('clear' in body) await clearThreads(owner, await withInboxSameChatIds(owner, [id]), { keepStarred: body.keepStarred === true });
    else {
      await getThread(owner, id);
      // El mismo chat en otras cuentas: leer, Hecho, archivar, posponer y silenciar valen para todas (la bandeja lo
      // muestra una vez); fijar, no leído, recordatorios y carpetas, solo en este.
      const action = (body as ThreadAction).action;
      const ids = (SAME_CHAT_ACTIONS as readonly string[]).includes(action) ? await withInboxSameChatIds(owner, [id]) : [id];
      await threadAction(owner, ids, body as ThreadAction);
      // Abrir el chat: tildes azules en WhatsApp (como WhatsApp Web), después de responder.
      if ((body as ThreadAction).action === 'seen') {
        try {
          after(() => Promise.all(ids.map((x) => markChatReadOnWhatsapp(owner, x).catch(() => null))));
        } catch {
          /* fuera de un pedido (tests) */
        }
      }
    }
    return iJson({ thread: await getThread(owner, id, await loadInternalSet(ws, { inboxOwner: owner })) });
  });
}

/**
 * Saca el chat de Inbox (no lo borra de WhatsApp ni de Gmail): queda en "Sacados de Inbox" para recuperarlo
 * (lib/inbox/removed.ts). Con ?purge=1, un chat ya sacado se borra del todo.
 */
export async function DELETE(req: Request, ctx: Ctx) {
  const { id } = await ctx.params;
  return withOwner(async (owner) => {
    const purge = new URL(req.url).searchParams.get('purge') === '1';
    // Sacar de Inbox saca el chat de todas las cuentas donde está (si no, volvería por la otra).
    const done = purge ? await purgeThreads(owner, [id]) : await removeThreads(owner, await withInboxSameChatIds(owner, [id]));
    if (!done.length) throw new InboxError('not_found', 404);
    return iJson({ ok: true });
  });
}
