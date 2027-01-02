/**
 * Inbox: WhatsApp personal por QR. Reusa el adaptador de Evolution API de
 * Groups (lib/groups-provider-managed.ts): el mismo servidor, una instancia
 * propia por cuenta personal, con nombre y token al azar que genera el
 * servidor. El token de la instancia vive cifrado en inbox_accounts.config;
 * la clave global del servidor nunca se guarda en la cuenta.
 *
 * En tests y demo (GROUPS_FAKE=1) usa el proveedor falso de Groups: muestra
 * un QR, a los segundos queda conectado y nada sale a WhatsApp.
 */
import { fakeProvider, fakeProviderAllowed } from '../groups-provider-fake';
import { deleteManagedInstance, managedEnv, managedProvider, newManagedInstance, queueManagedDelete, validManagedConfig, type ManagedEnv } from '../groups-provider-managed';
import { cleanPushName } from '../groups-provider-bridge';
import { META_AI_JID, PROVIDER_CAPS, ProviderError, type ProviderCaps, type MediaRef, isBotJid, isLidJid, lidDigits, phoneDigits, type ConnectState, type GroupsProvider, type InboundEvent } from '../groups-provider';
import { getDb } from '../db';
import { fetchStateOf, logMediaFailure } from '../wa-media-wire';
import { eagerWorthy } from '../wa-media-jobs';
import { openWire, sealWire } from '../wa-media-wire-seal';
import type { ForwardFlag } from '../wa-forward';
import { storeLinkHq } from '../wa-link-thumb';
import { mentionSendOpts } from '../wa-mention-all';
import {
  addMessage,
  addMessageToChat,
  createAccount,
  findThread,
  listAccounts,
  nowIso,
  readAccountConfig,
  setAccountState,
  upsertThread,
  writeAccountConfig,
  type AccountRow,
  type ThreadRow,
} from './core';
import { InboxError, MAX_WHATSAPP_ACCOUNTS, normalizeWaJid, waKindOf, type AccountStatus } from './types';
import { messageMeta, storePresence, storeReaction } from './wa-meta';
import { contactInput, inboxScope, learnFromEvents, senderPhoneFor } from './wa-names';
import { contactsFromMessage, lidPhonePairs, lookupContacts, displayName, phoneForLid, resolveLidChats, type ContactInput } from '../wa-contacts';
import { inboxTwinsFromMessages, mergeLidChats, routeLidByKnownMessages } from '../wa-dedupe-run';
import { pokeLive } from '../wa-live';
import { transientError } from '../transient-error';
import { headerWebhookTarget, type WebhookTarget } from '../wa-webhook-secret';
import { isOwnChat, routeSelfChat } from '../wa-self-chat';
import { appendEditHistorySql } from '../wa-edit-history';
import { ackAlreadyApplied, rememberAck } from '../wa-ack-dedupe';

function appBase(): string {
  return (process.env.NEXTAUTH_URL ?? 'http://localhost:3000').replace(/\/$/, '');
}

/**
 * Servidor de WhatsApp de Inbox: por defecto el mismo Evolution de Groups
 * (GROUPS_BRIDGE_URL/KEY), con una instancia por cuenta. INBOX_BRIDGE_URL y
 * INBOX_BRIDGE_KEY lo mandan a otro servidor si algún día hace falta separarlo.
 */
export function inboxBridgeEnv(): ManagedEnv | null {
  const baseUrl = String(process.env.INBOX_BRIDGE_URL ?? '').trim().replace(/\/+$/, '');
  const globalKey = String(process.env.INBOX_BRIDGE_KEY ?? '').trim();
  if (baseUrl && globalKey && /^https?:\/\/[^\s]+$/.test(baseUrl)) return { baseUrl, globalKey };
  return managedEnv();
}

export function whatsappAvailable(): boolean {
  return fakeProviderAllowed() || inboxBridgeEnv() !== null;
}

/** URL vieja, con el secreto en la ruta. Solo la aceptamos (instancias registradas antes); no se registra más. */
export function webhookUrlFor(account: Pick<AccountRow, 'id' | 'webhook_secret'>): string {
  return `${appBase()}/api/inbox/webhook/${account.id}/${account.webhook_secret}`;
}

/** Lo que se le registra al servidor de WhatsApp: la URL sin secreto y el header que lo lleva (lib/wa-webhook-secret.ts). */
export function webhookTargetFor(account: Pick<AccountRow, 'id' | 'webhook_secret'>): WebhookTarget {
  return headerWebhookTarget(appBase(), '/api/inbox/webhook', account.id, account.webhook_secret ?? '');
}

/** Proveedor de la cuenta. Lanza si la cuenta no tiene credenciales válidas o el modo no está disponible. */
export function waProviderFor(account: AccountRow): GroupsProvider {
  if (account.kind !== 'whatsapp') throw new InboxError('invalid_account', 400);
  if (account.provider === 'fake') {
    if (!fakeProviderAllowed()) throw new InboxError('whatsapp_unavailable', 503);
    return fakeProvider(`inbox-${account.id}`);
  }
  if (account.provider === 'managed') {
    const cfg = readAccountConfig<{ session: string; instanceToken: string }>(account);
    const env = inboxBridgeEnv();
    // Sin servidor configurado no se arregla volviendo a vincular: se dice eso, no "no conectada".
    if (!env) throw new InboxError('whatsapp_unavailable', 503);
    if (!validManagedConfig(cfg)) throw new InboxError('not_connected', 409);
    // Inbox pide el historial completo al vincular (Groups no).
    return managedProvider(cfg, { env, fullHistory: true });
  }
  throw new InboxError('not_connected', 409);
}

/**
 * Lo que puede hacer el servidor de la cuenta, sin armar el proveedor (que lanza si falta la configuración).
 * Para mostrar (los ajustes de un grupo al abrirlo): leer no tiene que romperse por una configuración incompleta.
 */
export function waCapsFor(account: Pick<AccountRow, 'kind' | 'provider'>): ProviderCaps | null {
  if (account.kind !== 'whatsapp') return null;
  if (account.provider === 'fake' || account.provider === 'managed') return PROVIDER_CAPS[account.provider];
  return null;
}

function statusOf(s: ConnectState['status']): AccountStatus {
  return s === 'connected' ? 'connected' : s === 'qr' ? 'qr' : s === 'error' ? 'error' : s === 'pending' ? 'pending' : 'disconnected';
}

/** La primera cuenta de WhatsApp de la persona, creándola si no existe. */
export async function ensureWhatsappAccount(owner: string): Promise<AccountRow> {
  const existing = (await listAccounts(owner)).find((a) => a.kind === 'whatsapp');
  if (existing) return existing;
  return createAccount(owner, { kind: 'whatsapp', provider: '', label: 'WhatsApp' });
}

/**
 * La cuenta de WhatsApp a la que apunta un pedido: `accountId` (de la persona y de WhatsApp; otra es 404), o la
 * primera si no viene. null si la persona no tiene ninguna.
 */
export async function whatsappAccountFor(owner: string, accountId?: string | null): Promise<AccountRow | null> {
  const list = (await listAccounts(owner)).filter((a) => a.kind === 'whatsapp');
  if (!accountId) return list[0] ?? null;
  const found = list.find((a) => a.id === accountId);
  if (!found) throw new InboxError('not_found', 404);
  return found;
}

/**
 * "Agregar otro número": una cuenta de WhatsApp nueva para vincular. Reusa una que la persona agregó y nunca
 * vinculó (sin servidor), así cerrar el QR y volver a tocar el botón no deja cuentas vacías. Hasta
 * MAX_WHATSAPP_ACCOUNTS.
 */
export async function addWhatsappAccount(owner: string): Promise<AccountRow> {
  const list = (await listAccounts(owner)).filter((a) => a.kind === 'whatsapp');
  const unused = list.find((a) => !a.provider && a.status !== 'connected' && !a.address);
  if (unused) return unused;
  if (list.length >= MAX_WHATSAPP_ACCOUNTS) throw new InboxError('whatsapp_limit', 409);
  return createAccount(owner, { kind: 'whatsapp', provider: '', label: 'WhatsApp' });
}

/**
 * Arranca la vinculación por QR: crea la instancia (o reusa la que hay) y
 * devuelve el estado con el QR. La persona lo escanea desde WhatsApp ›
 * Dispositivos vinculados. `accountId`: una cuenta en particular (la persona
 * tiene varios números); `add`: un número más. Sin ninguno, la primera.
 */
export async function connectWhatsapp(owner: string, opts: { accountId?: string | null; add?: boolean } = {}): Promise<{ account: AccountRow; state: ConnectState }> {
  if (!whatsappAvailable()) throw new InboxError('whatsapp_unavailable', 503);
  let account = opts.add ? await addWhatsappAccount(owner) : ((await whatsappAccountFor(owner, opts.accountId)) ?? (await ensureWhatsappAccount(owner)));
  if (!account.provider || (account.provider === 'managed' && !validManagedConfig(readAccountConfig(account)))) {
    if (fakeProviderAllowed()) {
      await setAccountState(account.id, { provider: 'fake' });
    } else {
      await writeAccountConfig(account.id, newManagedInstance());
      await setAccountState(account.id, { provider: 'managed' });
    }
    account = (await whatsappAccountFor(owner, account.id))!;
  }
  // Empieza una vinculación (la primera, o la línea se volvió a vincular): lo que entre desde ahora es "nuevo"; los
  // chats que ya estaban conservan lo que la persona hizo (isFreshThread). Con la cuenta ya conectada no cambia.
  if (account.status !== 'connected') {
    const linkedAt = nowIso();
    await getDb().prepare('UPDATE inbox_accounts SET linked_at = ? WHERE id = ?').run(linkedAt, account.id);
    account.linked_at = linkedAt;
  }
  let state: ConnectState;
  try {
    const target = webhookTargetFor(account);
    state = await waProviderFor(account).connect(target.url, target.headers);
  } catch (err) {
    await setAccountState(account.id, { status: 'error', error: err instanceof ProviderError ? err.code : 'provider_error' });
    throw new InboxError(err instanceof ProviderError && err.code === 'unreachable' ? 'whatsapp_unreachable' : 'whatsapp_error', 502);
  }
  await applyState(account, state);
  return { account, state };
}

/**
 * Código para vincular desde el teléfono en vez de escanear el QR (WhatsApp › Dispositivos vinculados › Vincular con
 * el número de teléfono). La vinculación ya arrancó (connectWhatsapp); `phone`: el de ese teléfono, con código de país.
 */
export async function pairWhatsapp(account: AccountRow, phone: string): Promise<{ code: string }> {
  const digits = phoneDigits(phone);
  if (digits.length < 8 || digits.length > 15) throw new InboxError('invalid_phone', 400);
  if (!account.provider) throw new InboxError('not_connected', 409);
  const provider = waProviderFor(account);
  if (!provider.caps.pairing || !provider.pairingCode) throw new InboxError('pairing_unsupported', 400);
  try {
    if ((await provider.state()).status === 'connected') throw new InboxError('already_connected', 409);
    return { code: await provider.pairingCode(digits) };
  } catch (err) {
    if (err instanceof InboxError) throw err;
    if (err instanceof ProviderError && err.code === 'invalid_phone') throw new InboxError('invalid_phone', 400);
    throw new InboxError(err instanceof ProviderError && err.code === 'unreachable' ? 'whatsapp_unreachable' : 'whatsapp_error', 502);
  }
}

/** Estado actual (para el QR que se refresca): lo pide al servidor y lo guarda. */
export async function whatsappState(account: AccountRow): Promise<ConnectState> {
  let state: ConnectState;
  try {
    state = await waProviderFor(account).state();
  } catch (err) {
    if (err instanceof InboxError) return { status: 'disconnected' };
    return { status: account.status === 'connected' ? 'connected' : 'error' };
  }
  await applyState(account, state);
  return state;
}

async function applyState(account: AccountRow, state: ConnectState): Promise<void> {
  const status = statusOf(state.status);
  const patch: Parameters<typeof setAccountState>[1] = { status, error: status === 'error' ? account.error || 'provider_error' : '' };
  if (state.phone) patch.address = phoneDigits(state.phone);
  // Primera conexión: arranca la importación de lo que guardó el servidor, con un margen
  // para que WhatsApp termine de mandar el historial (cada tanda nueva la vuelve a correr).
  const first = status === 'connected' && !account.sync_cursor;
  if (first) patch.sync_cursor = backfillCursor(Date.now() + BACKFILL_DELAY_MS);
  const wasConnected = account.status === 'connected';
  await setAccountState(account.id, patch);
  Object.assign(account, patch);
  // Recién conectada (o sin el dato todavía): sus confirmaciones de lectura (lib/wa-privacy.ts).
  if (status === 'connected' && (!wasConnected || !account.privacy_at)) {
    const { refreshPrivacy } = await import('../wa-privacy');
    try {
      await refreshPrivacy('inbox', account.id, waProviderFor(account));
    } catch {
      // Sin proveedor: la lee el repaso diario.
    }
  }
  // Y, detrás de ese arranque rápido (los chats recientes), todo el historial que guardó el servidor: una
  // importación en segundo plano que se retoma sola (lib/inbox/import-jobs.ts). Una vez por cuenta. El servidor
  // falso de las pruebas no la arranca solo: sus chats de mentira no tienen que aparecer en cada cuenta de prueba.
  if (first && account.provider !== 'fake') {
    const { ensureAutoImport } = await import('./import-jobs');
    await ensureAutoImport(account, 'whatsapp').catch(() => null);
  }
}

/**
 * Desvincula: cierra la sesión y borra la instancia (si el borrado falla, queda
 * en la cola de reintentos de Groups). Los chats guardados quedan, salvo que
 * `wipe` borre la cuenta entera.
 */
export async function disconnectWhatsapp(account: AccountRow): Promise<void> {
  try {
    await waProviderFor(account).disconnect();
  } catch {
    /* sin credenciales: no hay nada que cerrar */
  }
  if (account.provider === 'managed') {
    const cfg = readAccountConfig<{ session: string }>(account);
    const env = inboxBridgeEnv();
    const session = cfg.session;
    if (session && env) {
      // Si el borrado falla y es el servidor de Groups, queda en su cola de reintentos.
      await deleteManagedInstance(session, { env }).catch(async () => {
        if (env.baseUrl === managedEnv()?.baseUrl) await queueManagedDelete(session).catch(() => null);
      });
    }
  }
  await writeAccountConfig(account.id, {});
  await setAccountState(account.id, { status: 'disconnected', provider: '', sync_cursor: '', error: '' });
  // La instancia y sus claves se borraron: la próxima vinculación arranca limpia y el aviso de archivado ya no vale.
  const { clearArchiveSyncError } = await import('../wa-archive-sync');
  await clearArchiveSyncError('inbox', account.id).catch(() => null);
  const { clearDelay } = await import('../wa-delivery-delay');
  await clearDelay('inbox', account.id).catch(() => null);
}

/**
 * Tipo con que se guarda (media_type) un archivo recibido. Un sticker es "sticker" aunque su mimetype sea
 * image/webp (antes quedaba "image" y la burbuja lo dibujaba como una foto grande); el resto sale del mimetype.
 */
export function inboxMediaType(mime: string, kind = ''): string {
  if (kind === 'sticker') return 'sticker';
  if (mime.startsWith('image/')) return 'image';
  if (mime.startsWith('video/')) return 'video';
  if (mime.startsWith('audio/')) return 'audio';
  return mime ? 'document' : '';
}

type MessageEvent = Extract<InboundEvent, { type: 'message' }>;

function threadInput(e: { chatId: string; isGroup?: boolean; chatName?: string; senderName?: string; fromMe?: boolean }) {
  const kind = e.isGroup || waKindOf(e.chatId) === 'group' ? 'group' : 'dm';
  // En un chat de a dos, el nombre es el de la otra persona (pushName de lo que manda ella). El de Meta AI ("@bot")
  // lo trae el evento también en lo propio (lib/wa-self-chat.ts).
  const title = kind === 'group' ? e.chatName : e.fromMe ? (isBotJid(e.chatId) ? e.chatName : undefined) : e.senderName || e.chatName;
  return { externalId: e.chatId, kind, title, handle: kind === 'dm' ? phoneDigits(e.chatId) : '' } as const;
}

async function ingestMessage(account: AccountRow, e: MessageEvent, history: boolean, onSaved: () => void = () => {}): Promise<boolean> {
  const input = threadInput(e);
  // Quien manda solo con su lid: el teléfono, si la libreta ya lo conoce.
  const senderPhone = e.fromMe ? '' : await senderPhoneFor(account, e).catch(() => e.senderPhone);
  const media = e.media;
  let body = e.body ?? '';
  if (!body && e.location) body = [e.location.name, e.location.address].filter(Boolean).join(' · ') || '📍';
  if (!body && e.contacts?.length) body = e.contacts.map((c) => c.name).filter(Boolean).join(', ');
  if (!body && e.poll) body = e.poll.question;
  if (!body && e.waEvent) body = e.waEvent.name;
  const { meta, kind } = messageMeta(e);
  // Una sola ida a la base: el chat, el mensaje y el chat al tope de la lista (lo que avisa a la pantalla).
  const { thread, added, id: savedId } = await addMessageToChat(account, input, {
    meta,
    kind,
    forwarded: !!e.forwarded,
    externalId: e.providerMessageId,
    fromMe: e.fromMe,
    senderName: e.fromMe ? '' : e.senderName,
    senderHandle: senderPhone,
    body,
    mediaType: media ? inboxMediaType(media.type, media.info?.kind) || 'document' : '',
    mediaName: media?.name ?? '',
    mediaRef: media?.fetchRef ? storedMediaRef(media.fetchRef) : '',
    replyTo: e.replyToProviderId ?? '',
    status: e.fromMe ? (e.status ?? 'sent') : '',
    sentAt: e.timestamp,
    history: history || e.history,
  });
  onSaved();
  // Ya estaba guardado sin la clave del archivo (llegó antes de que se guardara, o de otra vía) y ahora vino con ella
  // (por ejemplo, el historial que reenvía el teléfono): se completa, así el archivo se puede volver a bajar.
  if (!added && media?.fetchRef?.wire && e.providerMessageId) {
    // En todos los chats de la cuenta donde esté ese mensaje (el mismo puede estar en el chat del teléfono y en el del lid).
    await getDb()
      .prepare(
        `UPDATE inbox_messages SET media_ref = ? WHERE owner_id = ? AND external_id = ? AND media_type <> '' AND media_ref NOT LIKE '%"wire"%'
           AND thread_id IN (SELECT id FROM inbox_threads WHERE account_id = ?)`,
      )
      .run(storedMediaRef(media.fetchRef), account.owner_id, e.providerMessageId, account.id)
      .catch(() => null);
  }
  // La imagen grande de la vista previa del link (Maps, notas): se baja una vez, después de responder el webhook.
  if (added && e.link?.hq && !(history || e.history)) {
    const ref = e.link.hq;
    await afterResponse(async () => {
      if (await storeLinkHq('inbox_messages', savedId, ref).catch(() => false)) pokeLive('inbox', account.owner_id);
    });
  }
  // Quien tenga Inbox abierto en esta instancia se entera ya (lib/wa-live.ts).
  if (added) pokeLive('inbox', account.owner_id);
  // Un mensaje nuevo de otro (no el historial): el aviso push, si la persona lo prendió (lib/inbox/push.ts).
  if (added && !e.fromMe && !history && !e.history) {
    const msg = { threadId: thread.id, sentAt: e.timestamp ?? new Date().toISOString(), body, kind, sender: e.senderName || senderPhone, messageId: savedId };
    await afterResponse(() => import('./push').then((p) => p.notifyInboxMessage(account.owner_id, msg)));
    // Etiquetas por IA (lib/inbox/ai-labels.ts): a la cola, si la persona tiene alguna; el cron la vacía.
    await import('./ai-labels')
      .then((l) => l.enqueueIncomingChat(thread, msg.sentAt))
      .catch((err) => console.error('[inbox] ai labels enqueue', (err as Error)?.name ?? 'error'));
  }
  // Fleet: lo que escribiste en tu propio chat citando el aviso de un agente va a la cola de ese agente.
  if (added && e.fromMe && e.replyToProviderId && !history && !e.history) {
    await import('../fleet/link')
      .then((m) => m.routeWhatsappReply(account, e))
      .catch((err) => console.error('[inbox] fleet reply', (err as Error)?.name ?? 'error'));
  }
  // El archivo se baja y se guarda aparte (cola con reintentos, lib/wa-media-jobs.ts): desde ahí no depende de que el
  // servidor de WhatsApp siga teniendo el mensaje. Solo lo reciente; lo más viejo se guarda al abrirlo.
  if (added && media?.fetchRef && e.providerMessageId && eagerWorthy(e.timestamp)) {
    await getDb()
      .prepare(
        `INSERT INTO wa_media_jobs (app, message_id, scope_id, attempts, next_at, created_at)
         SELECT 'inbox', m.id, ?, 0, ?, ? FROM inbox_messages m WHERE m.thread_id = ? AND m.external_id = ? ON CONFLICT (app, message_id) DO NOTHING`,
      )
      // Unos segundos después: el gateway puede guardar el mensaje un instante después de avisarlo.
      .run(account.id, new Date(Date.now() + 5000).toISOString(), new Date().toISOString(), thread.id, e.providerMessageId)
      .catch(() => null);
  }
  // Un chat 1:1 que quedaría con el número (lo abrí yo, o llegó sin nombre): el nombre de la libreta. Si falla, el
  // mensaje ya está guardado: se loguea y se sigue.
  if (input.kind === 'dm' && thread.handle && (!thread.title || thread.title === thread.handle)) {
    try {
      const known = displayName((await lookupContacts(inboxScope(account), [thread.handle])).get(thread.handle));
      if (known) {
        await getDb().prepare("UPDATE inbox_threads SET title = ? WHERE id = ? AND (title = '' OR title = handle)").run(known.slice(0, 200), thread.id);
        thread.title = known;
      }
    } catch (err) {
      // eslint-disable-next-line no-console
      console.error('[inbox] chat name failed', (err as Error)?.name ?? 'error');
    }
  }
  return added;
}

/** ¿La tanda trae a alguien solo con su lid, o contactos? Entonces la libreta va antes de guardar los mensajes. */
function needsBookFirst(e: InboundEvent): boolean {
  if (e.type !== 'message') return e.type === 'contact' || e.type === 'archive' || e.type === 'read';
  const m = e as { chatId: string; senderPhone?: string; senderLid?: string; chatLid?: string };
  return isLidJid(m.chatId) || Boolean(m.chatLid) || (Boolean(m.senderLid) && !m.senderPhone);
}

/**
 * Archivar o desarchivar desde el teléfono (WhatsApp avisa con el id del chat,
 * que puede ser su lid). Un chat que todavía no está en Inbox no se crea por
 * esto: el aviso queda anotado y se aplica cuando el chat aparece; uno que ya está así no se toca; el eco viejo de un pedido nuestro se
 * ignora (lib/wa-archive-sync.ts). Nunca manda nada de vuelta a WhatsApp.
 * Desarchivarlo desde el teléfono cancela el pospuesto, como desarchivarlo acá.
 */
export async function applyPhoneArchive(account: AccountRow, chatId: string, archived: boolean): Promise<boolean> {
  const t = await findPhoneThread(account, chatId);
  const { isArchiveEcho, isStaleUnarchive, keptUnarchiveCause, noteArchiveConfirmed, releaseKeptLater, traceArchive } = await import('../wa-archive-sync');
  if (!t) {
    // El chat todavía no está (llega después con el historial) o vino por un lid sin teléfono conocido: queda anotado
    // y se aplica cuando aparece (lib/wa-archive-pending.ts).
    await import('../wa-archive-pending').then((m) => m.rememberPhoneArchive('inbox', account.id, chatId, archived)).catch(() => null);
    return traceArchive('inbox', chatId, archived, 'not_found');
  }
  // En Inbox, archivado es "archivado" o "hecho" (la misma vista y el mismo botón, y así se manda a WhatsApp).
  if ((!!t.archived_at || !!t.done_at) === archived) {
    // El teléfono quedó igual que acá: si fue por un envío nuestro, quedó tomado (verifyArchivePushes no lo reintenta).
    await noteArchiveConfirmed('inbox', t.id, archived);
    return traceArchive('inbox', chatId, archived, 'same');
  }
  if (await isStaleUnarchive('inbox', account.id, archived)) return traceArchive('inbox', chatId, archived, 'stale');
  // "Mantener archivado": el desarchivado que WhatsApp hace por un mensaje se ignora (lo re-archivamos); el que hizo la
  // persona en el teléfono apaga la marca, pasados unos segundos (lib/wa-archive-sync.ts, keptUnarchiveCause).
  if (!archived && t.keep_archived === 1) {
    if ((await keptUnarchiveCause('inbox', t)) === 'message') return traceArchive('inbox', chatId, archived, 'kept');
    if (await isArchiveEcho('inbox', t.id, archived)) return traceArchive('inbox', chatId, archived, 'echo');
    await releaseKeptLater('inbox', t.id, () => pokeLive('inbox', account.owner_id));
    return traceArchive('inbox', chatId, archived, 'deferred');
  }
  if (await isArchiveEcho('inbox', t.id, archived)) return traceArchive('inbox', chatId, archived, 'echo');
  traceArchive('inbox', chatId, archived, 'applied');
  // Desarchivar desde el teléfono un chat "hecho" acá lo vuelve a la bandeja (antes quedaba en Archivados).
  if (!archived) await getDb().prepare('UPDATE inbox_threads SET done_at = NULL WHERE id = ?').run(t.id);
  await getDb()
    .prepare(
      `UPDATE inbox_threads SET archived_at = ?, pinned_at = CASE WHEN ? THEN NULL ELSE pinned_at END,
         snoozed_until = CASE WHEN ? THEN snoozed_until ELSE NULL END, snooze_archived = CASE WHEN ? THEN snooze_archived ELSE 0 END, updated_at = ? WHERE id = ?`,
    )
    .run(archived ? nowIso() : null, archived ? 1 : 0, archived ? 1 : 0, archived ? 1 : 0, nowIso(), t.id);
  return true;
}

/** El id con que se guarda un chat del servidor: el del teléfono si llegó por lid y la libreta ya lo sabe. */
export async function bookChatId(account: Pick<AccountRow, 'id' | 'owner_id'>, chatId: string): Promise<string> {
  if (!isLidJid(chatId)) return chatId;
  const phone = await phoneForLid(inboxScope(account), lidDigits(chatId)).catch(() => '');
  return phone ? `${phone}@s.whatsapp.net` : chatId;
}

/** El chat de un aviso de WhatsApp, que puede venir con el lid (no crea nada). */
export async function findPhoneThread(account: AccountRow, chatId: string) {
  let t = await findThread(account.id, normalizeWaJid(chatId));
  if (!t && isLidJid(chatId)) {
    const phone = await phoneForLid(inboxScope(account), lidDigits(chatId)).catch(() => '');
    if (phone) t = await findThread(account.id, `${phone}@s.whatsapp.net`);
  }
  return t;
}

/**
 * Una edición o un borrado con el id propio puede ser de un mensaje de Meta AI (que ya está en su chat, lib/wa-self-chat.ts):
 * también se busca ahí. En cualquier otro chat, el mismo id (no suma nada).
 */
function botChatFor(account: Pick<AccountRow, 'address'>, chatId: string): string {
  return isOwnChat(chatId, account.address) ? META_AI_JID : chatId;
}

/** Guarda lo que manda el servidor de WhatsApp (webhook o historial). Devuelve cuántos mensajes nuevos entraron. */
export async function ingestWhatsappEvents(account: AccountRow, events: InboundEvent[], opts: { history?: boolean } = {}): Promise<{ messages: number; failed?: number }> {
  const db = getDb();
  let messages = 0;
  /** Mensajes que no se pudieron guardar (un error, no un repetido): el webhook responde 500 y el servidor reintenta. */
  let failed = 0;
  // La libreta (nombres de perfil, lid ↔ teléfono). Si la tanda trae a alguien solo con su lid, primero: los mensajes
  // ya la usan. Si no, la libreta no cambia cómo se guarda nada y se aprende mientras se guarda el mensaje.
  // Lo que llega como historial lleva la marca en cada mensaje (la libreta no pisa nombres con los de mensajes viejos).
  // Lo que llega con el id de la cuenta y no es del chat con uno mismo (Meta AI, un lid con el teléfono propio) va a su chat (lib/wa-self-chat.ts).
  const routed = routeSelfChat(events.slice(0, 2000), account.address);
  let slice = opts.history ? routed.map((e) => (e.type === 'message' && !e.history ? { ...e, history: true } : e)) : routed;
  let learning: Promise<unknown> | null = null;
  if (slice.some(needsBookFirst)) await learnFromEvents(account, slice).catch(() => null);
  else learning = learnFromEvents(account, slice).catch(() => null);
  // Un chat 1:1 que llegó por lid y cuyo teléfono ya se conoce va al chat del teléfono (no abre otro).
  slice = await resolveLidChats(inboxScope(account), slice).catch(() => slice);
  // Sin par en la libreta: un mensaje por lid que ya está en el chat de un teléfono (el eco de lo que mandé) es de esa
  // persona; va a ese chat y la libreta aprende el par (lib/wa-dedupe-run.ts).
  const resolved = slice;
  slice = await routeLidByKnownMessages('inbox', { ...inboxScope(account), ownerId: account.owner_id }, slice).catch(() => resolved);
  // Las respuestas y los cambios a eventos van al final: en el historial, el evento puede venir más adelante en la
  // misma tanda (y si viene en otra, la respuesta lo espera: lib/wa-event-waiting.ts; cambios: lib/wa-event-edit.ts).
  // Los mensajes de sistema también: su chat puede llegar con un mensaje más adelante en la tanda del historial.
  const late = (e: InboundEvent) => e.type === 'event_response' || e.type === 'event_edit' || e.type === 'notice';
  if (slice.some(late)) slice = [...slice.filter((e) => !late(e)), ...slice.filter(late)];
  // Mensajes ya guardados: lo que falle después de guardarlos (el nombre del chat) no pide reintento.
  const stored = new Set<string>();
  for (const e of slice) {
    try {
      switch (e.type) {
        case 'message':
          if (await ingestMessage(account, e, !!opts.history, () => stored.add(e.providerMessageId))) messages++;
          break;
        case 'contact': {
          const t = await findThread(account.id, e.chatId);
          if (!t) break;
          if (e.name && (!t.title || t.title === t.handle)) await db.prepare('UPDATE inbox_threads SET title = ? WHERE id = ?').run(e.name.slice(0, 200), t.id);
          if (e.pictureUrl && /^https:\/\//.test(e.pictureUrl) && !t.avatar_url) await db.prepare('UPDATE inbox_threads SET avatar_url = ? WHERE id = ?').run(e.pictureUrl.slice(0, 2000), t.id);
          break;
        }
        case 'archive':
          await applyPhoneArchive(account, e.chatId, e.archived);
          break;
        case 'read': {
          // Marcado como leído o no leído en el teléfono (lib/wa-phone-read.ts). No crea chats.
          const t = await findPhoneThread(account, e.chatId);
          if (!t) break;
          const { inboxPhoneRead } = await import('../wa-phone-read');
          await inboxPhoneRead(t.id, e.read);
          break;
        }
        case 'participants':
        case 'group': {
          // Avisos del grupo (lo crearon, me agregaron, salió alguien): fila de sistema y, si es nuevo para mí, el chat (lib/wa-group-system.ts).
          const { inboxGroupEvent } = await import('../wa-group-system');
          await inboxGroupEvent(account, e);
          break;
        }
        case 'missing': {
          // WhatsApp entregó un mensaje que no se pudo descifrar: hueco en el chat y pedido de historial (lib/wa-history-gaps.ts).
          const t = await findPhoneThread(account, e.chatId);
          if (!t) break;
          const { recordMissing } = await import('../wa-history-gaps');
          await recordMissing('inbox', { chatId: t.id, accountId: account.id, scopeId: account.owner_id }, e);
          break;
        }
        case 'status': {
          // Una tilde igual o más baja que otra ya aplicada a ese mensaje no va a la base (lib/wa-ack-dedupe.ts).
          if (ackAlreadyApplied(`inbox:${account.id}`, e.providerMessageId, e.status, !!e.played)) break;
          // Las tildes no vuelven atrás (llega "entregado" después de "leído").
          const rank = "CASE status WHEN 'read' THEN 3 WHEN 'delivered' THEN 2 WHEN 'sent' THEN 1 ELSE 0 END";
          const next = { sent: 1, delivered: 2, read: 3, failed: 0 }[e.status] ?? 0;
          // Un "error" de WhatsApp después de que el servidor aceptó el mensaje no lo vuelve no enviado: en un grupo
          // llega si falla la entrega a un solo participante, y el mensaje salió (lib/wa-ack.ts).
          const guard = e.status === 'failed' ? "status = ''" : `${rank} < ${next}`;
          // La hora de cada estado queda en meta.ack, en la misma escritura (Info del mensaje de un 1:1, lib/inbox/wa-receipts.ts).
          const ticked = await db
            .prepare(
              `UPDATE inbox_messages SET status = ?, meta = json_set(CASE WHEN json_valid(meta) THEN meta ELSE '{}' END, '$.ack.' || ?, ?)
               WHERE owner_id = ? AND external_id = ? AND from_me = 1 AND ${guard} AND thread_id IN (SELECT id FROM inbox_threads WHERE account_id = ?)`,
            )
            .run(e.status, e.status, nowIso(), account.owner_id, e.providerMessageId, account.id);
          // Un "leído" que no era de un mensaje propio: puede ser de uno recibido que se leyó en el teléfono. La
          // conversación queda leída hasta ahí (lib/wa-phone-read.ts). Con las tildes de siempre no se consulta nada más.
          if (e.status === 'read' && ticked.changes === 0) {
            const { inboxPhoneReadUpTo } = await import('../wa-phone-read');
            await inboxPhoneReadUpTo(account, e.providerMessageId);
          }
          // Un audio escuchado (llega como 'read' después de "leído"): su hora, una sola vez.
          if (e.played) {
            await db
              .prepare(
                `UPDATE inbox_messages SET meta = json_set(CASE WHEN json_valid(meta) THEN meta ELSE '{}' END, '$.ack.played', ?)
                 WHERE owner_id = ? AND external_id = ? AND from_me = 1 AND json_extract(CASE WHEN json_valid(meta) THEN meta ELSE '{}' END, '$.ack.played') IS NULL
                   AND thread_id IN (SELECT id FROM inbox_threads WHERE account_id = ?)`,
              )
              .run(nowIso(), account.owner_id, e.providerMessageId, account.id);
          }
          // Las tildes de la fila de la lista, si es el último mensaje del chat y cambiaron: la misma tilde otra vez
          // (un reintento, un "leído" de un mensaje viejo) no reescribe el chat ni dispara sus triggers.
          // El IN no puede mirar la fila de afuera: así corre una sola vez y por índice (owner_id, external_id). Con la
          // hora del chat adentro, SQLite recorría todos los mensajes una vez por cada chat de la cuenta, con la única
          // escritura de la base tomada (caída del 31/12/2026).
          const ofThread = (col: string) => `(SELECT m.${col} FROM inbox_messages m WHERE m.thread_id = inbox_threads.id AND m.external_id = ?)`;
          await db
            .prepare(
              `UPDATE inbox_threads SET last_status = ${ofThread('status')}
               WHERE id IN (SELECT m.thread_id FROM inbox_messages m WHERE m.owner_id = ? AND m.external_id = ? AND m.from_me = 1)
                 AND account_id = ? AND last_from_me = 1
                 AND last_message_at = ${ofThread('sent_at')}
                 AND last_status IS NOT ${ofThread('status')}`,
            )
            .run(e.providerMessageId, account.owner_id, e.providerMessageId, account.id, e.providerMessageId, e.providerMessageId);
          // Solo si la tilde entró: sin cambios puede ser un mensaje que todavía no está guardado.
          if (ticked.changes > 0) rememberAck(`inbox:${account.id}`, e.providerMessageId, e.status);
          break;
        }
        case 'reaction':
          await storeReaction(
            account,
            e.chatId,
            e.targetProviderMessageId,
            { emoji: e.emoji, by: e.fromMe ? 'me' : e.senderPhone || e.senderName || '?', name: e.fromMe ? '' : e.senderName, at: e.at || nowIso() },
            // La propia que llega acá salió del teléfono (la de acá ya quedó guardada y su eco no cambia nada).
            { owner: account.owner_id, fromMe: e.fromMe, ...(e.fromMe ? { origin: { via: 'phone' as const } } : {}) },
          );
          break;
        case 'presence':
          await storePresence(account, e);
          break;
        case 'poll_vote': {
          // Un voto por persona; el propio (también el eco de uno mandado desde acá) no cuenta dos veces (lib/inbox/wa-polls.ts).
          const { ingestInboxVote } = await import('./wa-polls');
          await ingestInboxVote(account, e);
          break;
        }
        case 'event_edit': {
          // Un evento cambiado o cancelado en el teléfono: la tarjeta pasa a ser el evento de ahora.
          const { applyInboxEventEdit } = await import('../wa-event-edit');
          await applyInboxEventEdit(account, e);
          break;
        }
        case 'event_response': {
          // Quién va a un evento: una respuesta por persona, guardada como un voto (lib/wa-event-rsvps.ts).
          const { ingestInboxEventResponse } = await import('./wa-polls');
          await ingestInboxEventResponse(account, e);
          break;
        }
        case 'edit': {
          // El texto de antes queda en las ediciones anteriores (lib/wa-edit-history.ts), en el mismo UPDATE. La misma
          // edición otra vez (el eco de una hecha desde acá, un reintento) no cambia nada, y una más vieja que llega
          // tarde no pisa la de ahora.
          const body = e.body.slice(0, 100_000);
          const when = e.at && Number.isFinite(Date.parse(e.at)) ? new Date(e.at).toISOString() : nowIso();
          await db
            .prepare(
              `UPDATE inbox_messages SET edit_history = ${appendEditHistorySql('COALESCE(edited_at, sent_at)')}, body = ?, edited = 1, edited_at = ?
               WHERE external_id = ? AND thread_id IN (SELECT id FROM inbox_threads WHERE account_id = ? AND external_id IN (?, ?))
                 AND body IS NOT ? AND (edited_at IS NULL OR edited_at <= ?)`,
            )
            .run(body, when, e.providerMessageId, account.id, e.chatId, botChatFor(account, e.chatId), body, when);
          break;
        }
        case 'pin': {
          // Fijado o desfijado en WhatsApp (el teléfono o alguien del chat): lo mismo acá.
          const { ingestInboxPin } = await import('./wa-actions');
          await ingestInboxPin(account.id, [e.chatId, botChatFor(account, e.chatId)], e.providerMessageId, e.pinned, e.at, e.durationSec);
          // Y el aviso en el chat, como en WhatsApp: "Ana fijó un mensaje".
          const { inboxNotice, pinNotice } = await import('../wa-group-system');
          const n = pinNotice(e);
          if (n) await inboxNotice(account, n);
          break;
        }
        case 'notice': {
          // Un mensaje de sistema de WhatsApp (código de seguridad, mensajes temporales, link de invitación…): lib/wa-group-system.ts.
          const { inboxNotice } = await import('../wa-group-system');
          await inboxNotice(account, opts.history ? { ...e, history: true } : e);
          break;
        }
        case 'call': {
          // Inbox no guarda las llamadas como Lines: una perdida queda como aviso ("Llamada de voz perdida") y sube el chat.
          if (e.status !== 'missed' || e.direction !== 'in') break;
          const { inboxNotice } = await import('../wa-group-system');
          await inboxNotice(account, { chatId: e.chatId, providerMessageId: `call:${e.callId}`, notice: { t: 'missedCall', v: e.isVideo ? 1 : 0 }, at: e.timestamp }, { create: true });
          break;
        }
        case 'revoke':
          // Se marca y se conserva el contenido: solo lo ve la persona dueña de la cuenta.
          await db
            .prepare('UPDATE inbox_messages SET revoked_at = ? WHERE external_id = ? AND thread_id IN (SELECT id FROM inbox_threads WHERE account_id = ? AND external_id IN (?, ?))')
            .run(nowIso(), e.providerMessageId, account.id, e.chatId, botChatFor(account, e.chatId));
          break;
        case 'session': {
          const fresh = { ...account };
          await applyState(fresh, { status: e.status, phone: e.phone });
          break;
        }
        default:
          break;
      }
    } catch (err) {
      // Un evento roto no frena el resto. Pide reintento (500) solo un mensaje EN VIVO que no se pudo guardar por algo
      // pasajero (la base, la red): un mensaje roto del historial (messages.set, hasta 2000 por tanda) o con una forma
      // inesperada se loguea y se sigue; si no, el servidor reenviaría la tanda entera una y otra vez.
      if (e.type === 'message' && !opts.history && !e.history && !stored.has(e.providerMessageId) && transientError(err)) failed++;
      // eslint-disable-next-line no-console
      console.error('[inbox] webhook event failed', e.type, (err as Error)?.name ?? 'error');
    }
  }
  if (learning) await learning;
  // La misma persona con dos chats (lid y teléfono): se juntan cuando la tanda enseñó el par o trajo un mensaje
  // recibido que ya estaba en el otro (lib/wa-dedupe.ts). Nunca frena la tanda: lo en vivo, después de responder.
  const dedupe = () => dedupeBatch(account, slice).catch(() => null);
  if (opts.history || slice.some((e) => e.type === 'message' && e.history)) await dedupe();
  else await afterResponse(dedupe);
  // El historial que se pidió por un mensaje que faltaba (lib/wa-history-gaps.ts): si lo trajo, el hueco se cierra.
  if (messages > 0 && (opts.history || slice.some((e) => e.type === 'message' && e.history))) {
    await import('../wa-history-gaps').then((g) => g.resolveGaps('inbox', { accountId: account.id })).catch(() => 0);
  }
  // Llegó historial de estos chats: si se había pedido "Traer mensajes que faltan", el teléfono respondió.
  const pastChats = slice.flatMap((e) => (e.type === 'message' && e.history ? [e.chatId] : []));
  if (pastChats.length) await import('../wa-history-gaps').then((g) => g.noteHistoryArrived('inbox', account.id, pastChats)).catch(() => null);
  // Respuestas a eventos que llegaron antes que su evento (lib/wa-event-waiting.ts): si la tanda guardó el evento, entran.
  // Solo si la tanda trajo un evento: el resto de los mensajes no paga ni una consulta más.
  if (messages > 0 && slice.some((e) => e.type === 'message' && e.waEvent)) await import('./wa-polls').then((m) => m.adoptWaitingInboxResponses(account)).catch(() => 0);
  // Tildes, reacciones, ediciones, escribiendo: quien mira en esta instancia se entera ya.
  if (slice.length) pokeLive('inbox', account.owner_id);
  return failed ? { messages, failed } : { messages };
}

/** Corre el trabajo después de responder (next/server after); fuera de un request, acá mismo. */
async function afterResponse(job: () => Promise<unknown>): Promise<void> {
  try {
    const { after } = await import('next/server');
    after(job);
  } catch {
    await job();
  }
}

/** Después de una tanda: juntar los chats por lid con el del teléfono que esta tanda dejó a la vista. */
async function dedupeBatch(account: AccountRow, events: InboundEvent[]): Promise<void> {
  const items: ContactInput[] = [];
  const dm: string[] = [];
  for (const e of events) {
    if (e.type === 'message') {
      items.push(...contactsFromMessage(e));
      // Recibidos y propios: el eco de lo que mandé también llega a veces solo con el lid.
      if (!(e.isGroup || waKindOf(e.chatId) === 'group')) dm.push(e.providerMessageId);
    } else if (e.type === 'contact') {
      const c = contactInput(e);
      if (c) items.push(c);
    }
  }
  const lids = lidPhonePairs(items).map((p) => p.lid);
  const pairs = await inboxTwinsFromMessages(account, dm).catch(() => []);
  if (lids.length || pairs.length) await mergeLidChats('inbox', account.id, { lids, pairs });
}

/**
 * Chats del historial que manda WhatsApp al vincular (CHATS_SET de Evolution:
 * [{ remoteJid, instanceId, name }]). Aparecen en la lista aunque todavía no
 * haya mensajes. Los "@lid" se saltean: el chat queda con el id con teléfono
 * cuando llegan sus mensajes (si no, quedaría duplicado).
 */
export async function ingestHistoryChats(account: AccountRow, rows: unknown): Promise<number> {
  const list = Array.isArray(rows) ? rows : [];
  let n = 0;
  for (const raw of list.slice(0, 2000)) {
    const c = (raw ?? {}) as { remoteJid?: unknown; id?: unknown; name?: unknown; archived?: unknown; archive?: unknown };
    const jid = String(c.remoteJid ?? c.id ?? '');
    if (!/^[\d-]{5,40}@(s\.whatsapp\.net|g\.us)$/.test(jid)) continue;
    const isGroup = jid.endsWith('@g.us');
    try {
      const t = await upsertThread(account, { externalId: jid, kind: isGroup ? 'group' : 'dm', title: cleanPushName(c.name) || undefined, handle: isGroup ? '' : phoneDigits(jid) });
      // Los archivados del historial entran marcados como archivados (no ensucian la bandeja).
      if ((c.archived === true || c.archive === true) && isFreshThread(t, account)) await markArchived(t.id);
      n++;
    } catch {
      /* uno roto no frena el resto */
    }
  }
  return n;
}

/**
 * ¿El chat entró con esta vinculación? Lo que dice el teléfono de un chat (archivado, no leídos) se copia solo a los
 * chats nuevos: en uno que ya estaba acá (la línea se volvió a vincular o a importar) manda lo que la persona hizo en
 * Inbox (lo leyó, lo sacó de archivados, lo fijó), y no se pisa. "Con esta vinculación" es creado después de que se
 * empezó a vincular (inbox_accounts.linked_at, que connectWhatsapp pone al mostrar el QR), como hace Lines con el
 * arranque de su importación. Una cuenta vinculada antes de que existiera ese dato: solo lo creado en la última hora.
 */
export const LEGACY_FRESH_MS = 60 * 60 * 1000;
export function isFreshThread(t: Pick<ThreadRow, 'created_at'>, account: Pick<AccountRow, 'linked_at'>, now = Date.now()): boolean {
  const created = Date.parse(t.created_at);
  if (!Number.isFinite(created)) return false;
  const linked = account.linked_at ? Date.parse(account.linked_at) : NaN;
  return Number.isFinite(linked) ? created >= linked : now - created < LEGACY_FRESH_MS;
}

/**
 * Lo que el teléfono dice de un chat al importar lo que guardó el servidor (archivado, no leídos): solo en los chats
 * que entraron con esta vinculación (isFreshThread). Devuelve si se aplicó.
 */
export async function applyPhoneChatState(account: Pick<AccountRow, 'linked_at'>, t: Pick<ThreadRow, 'id' | 'created_at'>, c: { archived?: boolean; unread?: number }): Promise<boolean> {
  if (!isFreshThread(t, account)) return false;
  if (c.archived) await markArchived(t.id);
  if (c.unread && c.unread > 0) await getDb().prepare('UPDATE inbox_threads SET unread = ? WHERE id = ? AND unread = 0').run(Math.min(c.unread, 9999), t.id);
  return true;
}

/** Marca un chat como archivado sin tocar uno que ya lo está (conserva la fecha). */
export async function markArchived(threadId: string): Promise<void> {
  await getDb().prepare('UPDATE inbox_threads SET archived_at = COALESCE(archived_at, ?), pinned_at = NULL WHERE id = ?').run(nowIso(), threadId);
}

const BACKFILL_DELAY_MS = 60_000;

function backfillCursor(after: number): string {
  return JSON.stringify({ phase: 'chats', page: 0, after } satisfies Backfill);
}

/**
 * Vuelve a correr la importación desde el principio en un minuto. Se llama con
 * cada tanda de historial: mientras WhatsApp sigue mandando, se corre el
 * arranque; cuando termina, la importación trae lo que guardó el servidor
 * (también lo que no entró por el webhook por tamaño). Es idempotente.
 */
export async function scheduleWhatsappBackfill(accountId: string, now = Date.now()): Promise<void> {
  await getDb()
    .prepare("UPDATE inbox_accounts SET sync_cursor = ?, updated_at = ? WHERE id = ? AND kind = 'whatsapp'")
    .run(backfillCursor(now + BACKFILL_DELAY_MS), new Date(now).toISOString(), accountId);
}

/**
 * "Volver a sincronizar": WhatsApp manda el historial solo al vincular un
 * dispositivo. Cierra la sesión del servidor, crea una instancia nueva que
 * pide el historial completo y devuelve el QR para escanear de nuevo. Los
 * chats guardados quedan (no se duplican: el id de cada mensaje es el mismo).
 */
export async function resyncWhatsapp(owner: string, accountId?: string | null): Promise<{ account: AccountRow; state: ConnectState }> {
  const account = await whatsappAccountFor(owner, accountId);
  if (!account) throw new InboxError('not_connected', 409);
  await disconnectWhatsapp(account);
  return connectWhatsapp(owner, { accountId: account.id });
}

/** Manda un texto al chat y lo guarda como enviado. */
export async function sendWhatsappText(
  account: AccountRow,
  thread: ThreadRow,
  text: string,
  opts: { replyTo?: string; mentions?: string[]; clientId?: string; linkPreview?: boolean; forwarded?: boolean; forward?: ForwardFlag } = {},
): Promise<string> {
  if (account.status !== 'connected') throw new InboxError('not_connected', 409);
  // Ya no está en el grupo (salió o la sacaron): como en WhatsApp, no se puede escribir.
  if (thread.kind === 'group' && thread.left_at) throw new InboxError('group_left', 409);
  let id: string;
  try {
    const provider = waProviderFor(account);
    const o = {
      ...(opts.replyTo ? { replyTo: opts.replyTo } : {}),
      // "@all" va como marca aparte (lib/wa-mention-all.ts), solo en grupos y si el proveedor la manda.
      ...(thread.kind === 'group' ? mentionSendOpts(opts.mentions, provider.caps) : {}),
      ...(opts.linkPreview === false ? { linkPreview: false } : {}),
      // Reenvío: la marca "Reenviado" de WhatsApp (lib/wa-forward.ts). Un envío normal no la lleva.
      ...(opts.forwarded && opts.forward ? { forward: opts.forward } : {}),
    };
    id = (await provider.sendText(thread.external_id, text, Object.keys(o).length ? o : undefined)).id;
  } catch (err) {
    if (err instanceof InboxError) throw err;
    throw new InboxError(err instanceof ProviderError && err.code === 'not_connected' ? 'not_connected' : 'send_failed', 502);
  }
  await addMessage(thread, {
    externalId: id || `local-${Date.now()}`,
    fromMe: true,
    body: text,
    status: 'sent',
    replyTo: opts.replyTo ?? '',
    // clientId: un reintento del mismo envío no lo guarda dos veces. noPreview: la persona sacó la vista previa del link.
    // fwd: cuántas veces se reenvió (un reenvío de este suma uno).
    ...(opts.clientId || opts.linkPreview === false || (opts.forwarded && opts.forward)
      ? {
          meta: JSON.stringify({
            ...(opts.clientId ? { cid: opts.clientId } : {}),
            ...(opts.linkPreview === false ? { noPreview: true } : {}),
            ...(opts.forwarded && opts.forward ? { fwd: opts.forward.score } : {}),
          }),
          ...(opts.clientId ? { clientId: opts.clientId } : {}),
        }
      : {}),
    ...(opts.forwarded ? { forwarded: true } : {}),
  });
  // Quien tenga Inbox abierto en esta instancia (otra pestaña) lo ve ya.
  pokeLive('inbox', account.owner_id);
  return id;
}

/** Chat nuevo con un número (con código de país), desde `accountId` (uno de los números de la persona) o el primero. */
export async function startWhatsappChat(owner: string, phone: string, accountId?: string | null): Promise<ThreadRow> {
  const digits = phoneDigits(phone);
  if (digits.length < 8 || digits.length > 15) throw new InboxError('invalid_phone', 400);
  const account = await whatsappAccountFor(owner, accountId);
  if (!account || account.status !== 'connected') throw new InboxError('not_connected', 409);
  return upsertThread(account, { externalId: `${digits}@s.whatsapp.net`, kind: 'dm', handle: digits });
}

export const MAX_MEDIA_BYTES = 16 * 1024 * 1024;

/** La referencia de un archivo como se guarda en media_ref: la key del mensaje y la clave del archivo, cifrada. */
export function storedMediaRef(ref: MediaRef): string {
  const { wire, ...key } = ref;
  return JSON.stringify(wire ? { ...key, wire: sealWire(wire) } : key);
}

/** Lo guardado en media_ref → referencia para el proveedor; null si no se puede leer. */
export function readMediaRef(mediaRef: string): MediaRef | null {
  try {
    const raw = JSON.parse(mediaRef) as { providerMessageId?: unknown; chatId?: unknown; fromMe?: unknown; wire?: unknown };
    if (typeof raw.providerMessageId !== 'string' || typeof raw.chatId !== 'string') return null;
    const wire = openWire(raw.wire);
    return { providerMessageId: raw.providerMessageId, chatId: raw.chatId, fromMe: raw.fromMe === true, ...(wire ? { wire } : {}) };
  } catch {
    return null;
  }
}

/**
 * Baja un archivo recibido (foto, audio, documento) del servidor de WhatsApp. Si falla, el error dice por qué
 * (lib/wa-media-wire.ts): `media_gone` 410 (WhatsApp ya no lo tiene, o el gateway no tiene el mensaje y no hay
 * clave), `not_connected` 409 (la línea está desvinculada: al volver a vincular se puede pedir) o
 * `media_unavailable` 502 (pasajera).
 */
export async function fetchWhatsappMedia(account: AccountRow, mediaRef: string): Promise<{ data: Buffer; mimetype: string; filename: string }> {
  const ref = readMediaRef(mediaRef);
  if (!ref) throw new InboxError('not_found', 404);
  const connected = account.status === 'connected';
  // Desvinculada (sin instancia) o sin servidor configurado: not_connected (409), no es que el archivo no exista.
  // Para los archivos las dos son lo mismo: se reintenta cuando la línea vuelve (la tarea queda "offline").
  let p: GroupsProvider;
  try {
    p = waProviderFor(account);
  } catch (err) {
    if (err instanceof InboxError && err.code === 'whatsapp_unavailable') throw new InboxError('not_connected', 409);
    throw err;
  }
  if (!p.fetchMedia) throw new InboxError('not_found', 404);
  try {
    return await p.fetchMedia(ref, MAX_MEDIA_BYTES);
  } catch (err) {
    // El tipo de falla queda en el log (sin ids ni contenido).
    const state = fetchStateOf(logMediaFailure('inbox', err, !!ref.wire, connected));
    if (state === 'gone') throw new InboxError('media_gone', 410);
    if (state === 'offline') throw new InboxError('not_connected', 409);
    throw new InboxError('media_unavailable', 502);
  }
}

// ---------------------------------------------------------------------------
// Importación de lo que guardó el servidor al vincular (cron, en tandas)
// ---------------------------------------------------------------------------

interface Backfill {
  phase: 'chats' | 'messages' | 'done';
  page: number;
  queue?: string[];
  /** No antes de (ms): deja que WhatsApp termine de mandar el historial. */
  after?: number;
}

const CHATS_PAGE = 50;
const MAX_CHATS = 200;
const PER_CHAT = 40;

/**
 * Una tanda de la importación inicial de una cuenta conectada: primero los
 * chats (nombre, no leídos), después los últimos mensajes de cada uno. Se
 * reclama la cuenta con compare-and-set para que dos corridas no la pisen.
 */
export async function runWhatsappBackfill(account: AccountRow, deadline: number, now = new Date()): Promise<boolean> {
  let cursor: Backfill;
  try {
    cursor = JSON.parse(account.sync_cursor) as Backfill;
  } catch {
    return false;
  }
  if (!cursor?.phase || cursor.phase === 'done' || account.status !== 'connected') return false;
  if (cursor.after && cursor.after > now.getTime()) return false;
  const original = account.sync_cursor;
  const db = getDb();
  const nowS = now.toISOString();
  const claim = await db
    .prepare('UPDATE inbox_accounts SET sync_claimed_until = ? WHERE id = ? AND (sync_claimed_until IS NULL OR sync_claimed_until < ?)')
    .run(new Date(now.getTime() + 5 * 60_000).toISOString(), account.id, nowS);
  if (claim.changes === 0) return false;
  let provider: GroupsProvider;
  try {
    provider = waProviderFor(account);
  } catch {
    await db.prepare('UPDATE inbox_accounts SET sync_claimed_until = NULL WHERE id = ?').run(account.id);
    return false;
  }
  const history = provider.history;
  try {
    if (!history) cursor = { phase: 'done', page: 0 };
    while (history && cursor.phase !== 'done' && Date.now() < deadline) {
      if (cursor.phase === 'chats') {
        const rows = await history.chats(cursor.page, CHATS_PAGE);
        const queue = cursor.queue ?? [];
        for (const c of rows) {
          const chatId = await bookChatId(account, c.chatId);
          const t = await upsertThread(account, { externalId: chatId, kind: c.isGroup ? 'group' : 'dm', title: c.name || undefined, handle: c.isGroup ? '' : phoneDigits(chatId) });
          await applyPhoneChatState(account, t, c);
          if (c.pictureUrl && !t.avatar_url) await db.prepare("UPDATE inbox_threads SET avatar_url = ? WHERE id = ? AND avatar_url = ''").run(c.pictureUrl.slice(0, 2000), t.id);
          if (queue.length < MAX_CHATS) queue.push(c.remoteJid);
        }
        const last = rows.length < CHATS_PAGE || (cursor.page + 1) * CHATS_PAGE >= MAX_CHATS;
        cursor = last ? { phase: 'messages', page: 0, queue } : { phase: 'chats', page: cursor.page + 1, queue };
      } else {
        const queue = cursor.queue ?? [];
        const jid = queue.shift();
        if (!jid) {
          cursor = { phase: 'done', page: 0 };
          break;
        }
        const events = await history.messages(jid, PER_CHAT).catch(() => [] as InboundEvent[]);
        await ingestWhatsappEvents(account, events, { history: true });
        cursor = { phase: 'messages', page: 0, queue };
      }
    }
  } catch {
    // El servidor falló a mitad: se sigue en la próxima corrida desde el mismo punto.
  }
  // Si llegó historial nuevo mientras corría (scheduleWhatsappBackfill), gana ese reinicio.
  await db
    .prepare('UPDATE inbox_accounts SET sync_cursor = ?, last_sync_at = ?, updated_at = ? WHERE id = ? AND sync_cursor = ?')
    .run(JSON.stringify(cursor), nowS, nowS, account.id, original);
  await db.prepare('UPDATE inbox_accounts SET sync_claimed_until = NULL WHERE id = ?').run(account.id);
  return true;
}
