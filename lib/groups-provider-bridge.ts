/**
 * Groups: adaptadores del modo puente. Hablan con un gateway HTTP open source
 * autoalojado que abre una sesión de WhatsApp Web por QR:
 *
 * - WAHA (https://waha.devlike.pro): header X-Api-Key, sesión por nombre,
 *   webhooks con HMAC SHA-512 opcional (X-Webhook-Hmac).
 * - Evolution API v2 (https://doc.evolution-api.com): header apikey, una
 *   instancia por número, webhook por instancia.
 *
 * Es la vía que permite grupos (crear, miembros, admins, links), con el
 * riesgo de una sesión no oficial: WhatsApp puede restringir el número.
 *
 * La URL del gateway pasa por safeFetch (sin hosts privados) salvo en
 * self-host con ALLOW_PRIVATE_WEBHOOKS=true. Los errores no llevan la key.
 */
import { noticeFromProtocol, noticeFromStub, noticePerson } from './wa-system-notices';
import { readTextCapped, safeFetch, UnsafeUrlError } from './safe-fetch';
import { gatewayReason, mediaWireOf, wireMessage, type MediaWire } from './wa-media-wire';
import { linkHqOf } from './wa-link-thumb';
import { evolutionForward, forwardScoreOf } from './wa-forward';
import { groupAddressing, waMentionPayload, type MentionGroup } from './wa-mention-jids';
import { receiptTime, type GatewayReceipt } from './wa-receipts';
import { eventFrom, type WaEventInfo } from './wa-event';
import { eventResponseOf, evolutionEventResponse } from './wa-event-rsvps';
import {
  evolutionFileName,
  evolutionStickerBody,
  infoFromBaileys,
  locationFrom,
  parseVcard,
  planOutboundKind,
  type ContactCard,
  type LocationInfo,
  type MediaInfo,
} from './groups-media';
import {
  PROVIDER_CAPS,
  ProviderError,
  type CallStatus,
  errorFromStatus,
  hmacHex,
  isGroupJid,
  isBotJid,
  isLidJid,
  lidDigits,
  phoneDigits,
  safeEqual,
  inviteFailureOf,
  type ArchiveHealthProbe,
  type ArchiveRef,
  type BridgeConfig,
  type ChatInfo,
  type ConnectState,
  type ConnectStatus,
  type FetchedMedia,
  type FetchLike,
  type MediaRef,
  type GroupInfo,
  type GroupsProvider,
  type HistoryChat,
  type HistoryContact,
  type HistorySource,
  type InboundEvent,
  type LinkPreview,
  type MemberRole,
  type Participant,
  type ParticipantAction,
  type PrivacySettings,
  type FullPrivacySettings,
  type OwnProfile,
  type ParticipantResult,
  type PinKey,
  type ProviderKind,
  type WebhookRequest,
} from './groups-provider';

type Json = Record<string, unknown>;

export const defaultBridgeFetch: FetchLike = (url, init) => safeFetch(url, init, 15_000);
/**
 * Envíos de media: el gateway baja el archivo, lo convierte (JPEG, OGG/Opus,
 * WebP) y lo sube a WhatsApp antes de responder.
 */
export const mediaBridgeFetch: FetchLike = (url, init) => safeFetch(url, init, 90_000);
/** Bajar un archivo que el gateway le tiene que volver a pedir al teléfono. */
const slowMediaFetch: FetchLike = (url, init) => safeFetch(url, init, 45_000);

function baseOf(cfg: BridgeConfig): string {
  const base = String(cfg.baseUrl ?? '').trim().replace(/\/+$/, '');
  if (!/^https?:\/\//.test(base)) throw new ProviderError('invalid_config');
  return base;
}

/** Tope de una respuesta común del gateway (listas de grupos, estados, QR). */
export const BRIDGE_MAX_RESPONSE = 5 * 1024 * 1024;

export async function bridgeRequest(
  fetchImpl: FetchLike,
  url: string,
  headers: Record<string, string>,
  method: string,
  body?: unknown,
  opts: { maxBytes?: number; errorReason?: (text: string) => ProviderError['reason'] } = {},
): Promise<unknown> {
  const maxBytes = opts.maxBytes ?? BRIDGE_MAX_RESPONSE;
  let res: Response;
  try {
    res = await fetchImpl(url, {
      method,
      headers: { ...headers, accept: 'application/json', ...(body !== undefined ? { 'content-type': 'application/json' } : {}) },
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });
  } catch (err) {
    if (err instanceof UnsafeUrlError) throw new ProviderError('invalid_config');
    throw new ProviderError('unreachable');
  }
  if (!res.ok) {
    const err = errorFromStatus(res.status);
    // Solo si quien llama lo pide: el principio del cuerpo se reduce a una etiqueta (no se guarda ni se repite).
    if (opts.errorReason) err.reason = opts.errorReason(await readTextCapped(res, 2048).catch(() => ''));
    else await res.body?.cancel().catch(() => {});
    throw err;
  }
  // Se corta mientras se lee: ni el content-length ni el cuerpo pueden pasar el tope.
  if (Number(res.headers.get('content-length') ?? 0) > maxBytes) {
    await res.body?.cancel().catch(() => {});
    throw new ProviderError('provider_error', 413);
  }
  const text = await readTextCapped(res, maxBytes + 1).catch(() => '');
  if (Buffer.byteLength(text) > maxBytes) throw new ProviderError('provider_error', 413);
  if (!text) return {};
  try {
    return JSON.parse(text);
  } catch {
    return text;
  }
}

function idString(raw: unknown): string {
  if (typeof raw === 'string') return raw;
  const o = (raw ?? {}) as Json;
  return String(o._serialized ?? o.id ?? '');
}

/**
 * Id de WhatsApp con teléfono a partir de un id que puede ser "@lid" (anónimo).
 * Evolution v2.3 (Baileys 7) manda el alternativo en remoteJidAlt /
 * participantAlt; versiones anteriores, en senderPn / participantPn. Si no hay
 * ninguno con teléfono, queda el lid (sirve de id, nunca de teléfono).
 */
export function pnJid(primary: string, ...alts: unknown[]): string {
  if (!isLidJid(primary)) return primary;
  for (const a of alts) {
    const v = typeof a === 'string' ? a.trim() : '';
    if (v && !isLidJid(v) && /@(s\.whatsapp\.net|c\.us)$/.test(v)) return v;
  }
  return primary;
}

/** Teléfono de un participante de grupo (string o { id, phoneNumber, jid, lid }), sin lids. */
function participantPhone(raw: unknown): string {
  if (typeof raw === 'string') return phoneDigits(raw);
  const o = (raw ?? {}) as Json;
  for (const k of ['phoneNumber', 'jid', 'id', '_serialized']) {
    const v = typeof o[k] === 'string' ? (o[k] as string) : '';
    const d = phoneDigits(v);
    if (d) return d;
  }
  return '';
}

/**
 * Quién hizo algo en un grupo (author/owner de Baileys): el teléfono (dígitos) si alguno de los ids lo
 * trae, si no "<dígitos>@lid", o '' si no viene nada.
 */
export function groupPerson(...ids: unknown[]): string {
  for (const v of ids) {
    const d = typeof v === 'string' ? phoneDigits(v) : '';
    if (d) return d;
  }
  const lid = firstLid(...ids);
  return lid ? `${lid}@lid` : '';
}

/** Lid (dígitos) de un participante de grupo (string o { id, lid, jid }), '' si no trae. */
function participantLid(raw: unknown): string {
  if (typeof raw === 'string') return lidDigits(raw);
  const o = (raw ?? {}) as Json;
  for (const k of ['lid', 'id', 'jid', '_serialized']) {
    const d = lidDigits(typeof o[k] === 'string' ? (o[k] as string) : '');
    if (d) return d;
  }
  return '';
}

/** Primer lid (dígitos) entre varios ids posibles. */
function firstLid(...ids: unknown[]): string {
  for (const v of ids) {
    const d = typeof v === 'string' ? lidDigits(v) : '';
    if (d) return d;
  }
  return '';
}

/**
 * contextInfo.mentionedJid → cada id mencionado, sin repetir: los dígitos del
 * teléfono, o "<dígitos>@lid" para un lid (el texto trae "@<dígitos>" igual).
 */
export function mentionIds(raw: unknown): string[] {
  if (!Array.isArray(raw)) return [];
  const out: string[] = [];
  for (const j of raw.slice(0, 100)) {
    const s = typeof j === 'string' ? j : '';
    const lid = lidDigits(s);
    const id = lid ? `${lid}@lid` : phoneDigits(s);
    const d = lid || id;
    if (d && d.length >= 5 && d.length <= 20 && !out.includes(id)) out.push(id);
  }
  return out;
}

/** fileLength de Baileys: número, string o Long { low, high }. */
function byteLength(raw: unknown): number {
  if (typeof raw === 'number') return raw;
  if (typeof raw === 'string') return Number(raw) || 0;
  const o = (raw ?? {}) as { low?: number; high?: number };
  return typeof o.low === 'number' ? (o.low >>> 0) + (o.high ?? 0) * 2 ** 32 : 0;
}

/** Tope de lo que se baja de un archivo recibido (el de WhatsApp para fotos, video y audio). */
export const MAX_INBOUND_MEDIA = 16 * 1024 * 1024;

function roleOf(raw: unknown): MemberRole {
  const r = String(raw ?? '').toLowerCase();
  if (r === 'superadmin') return 'superadmin';
  if (r === 'admin' || r === 'true') return 'admin';
  return 'member';
}

/**
 * Un participante de WAHA (GET /api/{session}/groups/{id}/participants), con las formas de cada motor: WEBJS
 * ({ id: "<tel>@c.us" | "<lid>@lid", isAdmin, isSuperAdmin }), NOWEB ({ id, phoneNumber?, lid?, admin }), GOWS
 * ({ JID, PhoneNumber, LID, IsAdmin, IsSuperAdmin, DisplayName }) y la normalizada ({ id, role }). Quien solo viene por
 * su lid (grupos con los teléfonos ocultos) sale con phone '' y su lid: no entra en la lista de miembros, pero se
 * menciona (lib/wa-lid-members.ts). Sin teléfono ni lid, nada.
 */
export function wahaParticipant(raw: unknown): Participant[] {
  if (!raw || typeof raw !== 'object') return [];
  const p = raw as Json;
  const ids = [p.id, p.JID, p.PhoneNumber, p.phoneNumber, p.pn, p.LID, p.lid].map(idString).filter(Boolean);
  const phone = ids.map((id) => (isLidJid(id) ? '' : phoneDigits(id))).find((d) => /^\d{8,15}$/.test(d)) ?? '';
  // El lid: un id "@lid" o el campo lid/LID (a veces solo los dígitos).
  const bare = [p.LID, p.lid].map(idString).find((v) => /^\d{5,20}$/.test(v)) ?? '';
  const lid = ids.map((id) => (isLidJid(id) ? lidDigits(id) : '')).find(Boolean) || bare;
  if (!phone && !lid) return [];
  const role: MemberRole =
    p.isSuperAdmin || p.IsSuperAdmin ? 'superadmin' : p.isAdmin || p.IsAdmin ? 'admin' : roleOf(p.role ?? p.admin);
  const name = cleanPushName(p.DisplayName ?? p.pushName ?? p.notify ?? p.name);
  return [{ phone, role, ...(lid ? { lid } : {}), ...(name ? { name } : {}) }];
}

/** announce / restrict de la metadata del grupo (WAHA y Evolution usan los nombres de WhatsApp). */
function flagsOf(g: Json): { announce?: boolean; locked?: boolean } {
  const out: { announce?: boolean; locked?: boolean } = {};
  if (typeof g.announce === 'boolean') out.announce = g.announce;
  if (typeof g.restrict === 'boolean') out.locked = g.restrict;
  return out;
}

/** Mensajes temporales en segundos (0 apagados) de la metadata del grupo; null si no vino. */
export function ephemeralOf(raw: unknown): number | null {
  if (raw === undefined || raw === null || raw === '') return null;
  const n = Math.round(Number(raw));
  return Number.isFinite(n) && n >= 0 && n <= 366 * 86_400 ? n : null;
}

/** Tipo de media corto a partir del mimetype o del tipo de mensaje. */
function shortType(mime: string): string {
  return mime || 'file';
}

// ======================================================================
// WAHA
// ======================================================================

const WAHA_EVENTS = [
  'message.any',
  'message.reaction',
  'message.ack',
  'message.edited',
  'message.revoked',
  'session.status',
  'group.v2.participants',
  'call.received',
  'call.accepted',
  'call.rejected',
  'poll.vote',
];

function wahaStatus(raw: unknown): ConnectStatus {
  switch (String(raw ?? '').toUpperCase()) {
    case 'WORKING':
      return 'connected';
    case 'SCAN_QR_CODE':
      return 'qr';
    case 'STARTING':
      return 'pending';
    case 'FAILED':
      return 'error';
    default:
      return 'disconnected';
  }
}

const WAHA_ACK: Record<string, 'sent' | 'delivered' | 'read' | 'failed'> = {
  SERVER: 'sent',
  DEVICE: 'delivered',
  READ: 'read',
  PLAYED: 'read',
  ERROR: 'failed',
};

/** Webhook de WAHA → eventos normalizados. */
export function parseWahaWebhook(body: unknown): InboundEvent[] {
  const b = (body ?? {}) as Json;
  const event = String(b.event ?? '');
  const p = (b.payload ?? {}) as Json;
  const data = (p._data ?? {}) as Json;
  switch (event) {
    case 'message':
    case 'message.any': {
      const fromMe = p.fromMe === true;
      // Un 1:1 que WAHA direcciona por lid: el id con teléfono viene al lado (NOWEB: key.remoteJidAlt, GOWS: Info.*Alt).
      const wkey = (data.key ?? {}) as Json;
      const winfo = (data.Info ?? {}) as Json;
      const rawChat = String(fromMe ? p.to ?? '' : p.from ?? '');
      const chatId = pnJid(rawChat, wkey.remoteJidAlt, wkey.senderPn, data.senderPn, p.senderPn, fromMe ? winfo.RecipientAlt : winfo.SenderAlt);
      const chatLid = !isGroupJid(rawChat) && isLidJid(rawChat) && chatId !== rawChat ? lidDigits(rawChat) : '';
      const id = String(p.id ?? '');
      if (!chatId || !id || chatId === 'status@broadcast') return [];
      const isGroup = isGroupJid(chatId);
      const sender = isGroup ? String(p.participant ?? data.author ?? '') : fromMe ? '' : chatId;
      const media = p.hasMedia && p.media ? (p.media as Json) : null;
      const ts = Number(p.timestamp);
      return [
        {
          type: 'message',
          chatId,
          isGroup,
          fromMe,
          senderPhone: phoneDigits(sender),
          senderName: String(data.notifyName ?? p.notifyName ?? ''),
          providerMessageId: id,
          body: String(p.body ?? ''),
          media: media
            ? { url: media.url ? `bridge:${String(media.url)}` : '', type: shortType(String(media.mimetype ?? '')), name: String(media.filename ?? '') }
            : undefined,
          replyToProviderId: p.replyTo ? idString((p.replyTo as Json).id ?? p.replyTo) || undefined : undefined,
          timestamp: Number.isFinite(ts) && ts > 0 ? new Date(ts * 1000).toISOString() : undefined,
          ...(chatLid ? { chatLid } : {}),
        },
      ];
    }
    case 'message.reaction': {
      const r = (p.reaction ?? {}) as Json;
      const fromMe = p.fromMe === true;
      const chatId = String(fromMe ? p.to ?? p.from ?? '' : p.from ?? '');
      if (!chatId || !r.messageId) return [];
      return [
        {
          type: 'reaction',
          chatId,
          targetProviderMessageId: String(r.messageId),
          emoji: String(r.text ?? ''),
          senderPhone: phoneDigits(String(p.participant ?? (isGroupJid(chatId) ? '' : chatId))),
          senderName: String(data.notifyName ?? ''),
          fromMe,
          ...(Number(p.timestamp) > 0 ? { at: new Date(Number(p.timestamp) * 1000).toISOString() } : {}),
        },
      ];
    }
    case 'message.edited': {
      const target = String(p.editedMessageId ?? '');
      const chatId = String(p.fromMe === true ? p.to ?? '' : p.from ?? '');
      if (!target || !chatId) return [];
      const ets = Number(p.timestamp);
      return [{ type: 'edit', chatId, providerMessageId: target, body: String(p.body ?? ''), ...(Number.isFinite(ets) && ets > 0 ? { at: new Date(ets * 1000).toISOString() } : {}) }];
    }
    case 'message.revoked': {
      const ref = ((p.after ?? p.before ?? {}) as Json) ?? {};
      const target = String(p.revokedMessageId ?? ((p.before ?? {}) as Json).id ?? '');
      const chatId = String(ref.fromMe === true ? ref.to ?? '' : ref.from ?? '');
      if (!target || !chatId) return [];
      return [{ type: 'revoke', chatId, providerMessageId: target }];
    }
    case 'call.received':
    case 'call.accepted':
    case 'call.rejected': {
      const chatId = String(p.from ?? '');
      if (!p.id || !chatId || isGroupJid(chatId)) return [];
      const status = event === 'call.received' ? 'ringing' : event === 'call.accepted' ? 'answered' : 'rejected';
      const ts = Number(p.timestamp);
      return [
        {
          type: 'call',
          chatId,
          callId: String(p.id),
          direction: 'in',
          status,
          senderPhone: phoneDigits(chatId),
          isVideo: p.isVideo === true,
          timestamp: Number.isFinite(ts) && ts > 0 ? new Date(ts * 1000).toISOString() : undefined,
        },
      ];
    }
    case 'message.ack': {
      const st = WAHA_ACK[String(p.ackName ?? '').toUpperCase()];
      if (!st || !p.id) return [];
      return [{ type: 'status', providerMessageId: String(p.id), status: st }];
    }
    case 'session.status': {
      const me = (p.me ?? (b.me as Json) ?? {}) as Json;
      return [{ type: 'session', status: wahaStatus(p.status), phone: me.id ? phoneDigits(String(me.id)) : undefined }];
    }
    case 'poll.vote': {
      // { vote: { id, from, to, participant?, fromMe, selectedOptions, timestamp }, poll: { id, to, from, fromMe } }
      // (PollVotePayload de WAHA). El voto propio (fromMe: desde el teléfono, o el eco de uno mandado con
      // sendPollVote) también llega: queda como el voto de la cuenta, sin contar dos veces.
      const vote = (p.vote ?? {}) as Json;
      const poll = (p.poll ?? {}) as Json;
      const pollId = idString(poll.id);
      const chatId = String(poll.fromMe === false ? poll.from ?? '' : poll.to ?? vote.to ?? '');
      if (!pollId) return [];
      const fromMe = vote.fromMe === true;
      const voter = fromMe ? '' : String(vote.participant ?? (isGroupJid(String(vote.from ?? '')) ? '' : vote.from) ?? '');
      const voterLid = lidDigits(voter);
      return [
        {
          type: 'poll_vote',
          chatId: chatId || String(vote.to ?? ''),
          pollProviderMessageId: pollId,
          voterPhone: phoneDigits(voter),
          voterName: fromMe ? '' : String(((vote._data ?? {}) as Json).notifyName ?? ''),
          ...(voterLid ? { voterLid } : {}),
          ...(fromMe ? { fromMe: true } : {}),
          options: Array.isArray(vote.selectedOptions) ? (vote.selectedOptions as Array<string | number>) : [],
        },
      ];
    }
    case 'group.v2.participants': {
      const group = (p.group ?? {}) as Json;
      const map: Record<string, ParticipantAction> = { join: 'add', leave: 'remove', promote: 'promote', demote: 'demote' };
      const action = map[String(p.type ?? '')];
      const parts = Array.isArray(p.participants) ? (p.participants as Json[]) : [];
      if (!action || !group.id) return [];
      return [{ type: 'participants', chatId: String(group.id), action, phones: parts.map((x) => phoneDigits(idString(x.id ?? x))) }];
    }
    default:
      return [];
  }
}

/** HMAC de WAHA (si el gateway lo manda): X-Webhook-Hmac = HMAC-SHA512(body, secret). */
export function verifyWahaHmac(req: WebhookRequest, secret: string): boolean {
  const header = req.headers.get('x-webhook-hmac');
  // Sin HMAC: alcanza con el secreto de la URL (lo valida la ruta antes).
  if (!header) return true;
  return safeEqual(header.trim().toLowerCase(), hmacHex('sha512', secret, req.rawBody));
}

export function wahaProvider(
  cfg: BridgeConfig,
  opts: { fetch?: FetchLike; webhookSecret?: string } = {},
): GroupsProvider {
  const f = opts.fetch ?? defaultBridgeFetch;
  const session = encodeURIComponent(cfg.session || 'default');
  const headers = { 'x-api-key': cfg.apiKey ?? '' };
  const api = (path: string, method = 'GET', body?: unknown) => bridgeRequest(f, `${baseOf(cfg)}${path}`, headers, method, body);
  const jid = (phone: string) => `${phoneDigits(phone)}@c.us`;
  const gid = (id: string) => encodeURIComponent(id);

  async function state(): Promise<ConnectState> {
    const s = (await api(`/api/sessions/${session}`)) as Json;
    const status = wahaStatus(s.status);
    const me = (s.me ?? {}) as Json;
    const out: ConnectState = { status, phone: me.id ? phoneDigits(String(me.id)) : undefined };
    if (status === 'qr') {
      const qr = (await api(`/api/${session}/auth/qr?format=image`).catch(() => null)) as Json | null;
      if (qr?.data) out.qr = `data:${String(qr.mimetype ?? 'image/png')};base64,${String(qr.data)}`;
    }
    return out;
  }

  async function participantCall(groupId: string, path: string, phones: string[]): Promise<ParticipantResult[]> {
    await api(`/api/${session}/groups/${gid(groupId)}/${path}`, 'POST', { participants: phones.map((p) => ({ id: jid(p) })) });
    return phones.map((phone) => ({ phone, ok: true }));
  }

  /** Config de la sesión: el webhook con su firma HMAC y los headers propios (el secreto). */
  function wahaConfig(webhookUrl: string, headers?: Record<string, string>) {
    const customHeaders = Object.entries(headers ?? {}).map(([name, value]) => ({ name, value }));
    return {
      webhooks: [
        {
          url: webhookUrl,
          events: WAHA_EVENTS,
          ...(opts.webhookSecret ? { hmac: { key: opts.webhookSecret } } : {}),
          ...(customHeaders.length ? { customHeaders } : {}),
        },
      ],
    };
  }

  return {
    kind: 'waha',
    caps: PROVIDER_CAPS.waha,
    async pairingCode(phone) {
      const r = (await api(`/api/${session}/auth/request-code`, 'POST', { phoneNumber: phoneDigits(phone) })) as Json;
      const code = String(r.code ?? '').trim();
      if (!code) throw new ProviderError('provider_error');
      return code;
    },
    async connect(webhookUrl, headers) {
      const config = wahaConfig(webhookUrl, headers);
      try {
        await api('/api/sessions', 'POST', { name: cfg.session || 'default', start: true, config });
      } catch (err) {
        // Ya existe: se actualiza el webhook y se arranca.
        if (!(err instanceof ProviderError) || (err.httpStatus !== 409 && err.httpStatus !== 422)) throw err;
        await api(`/api/sessions/${session}`, 'PUT', { name: cfg.session || 'default', config });
        await api(`/api/sessions/${session}/start`, 'POST').catch(() => null);
      }
      return state();
    },
    state,
    async disconnect() {
      await api(`/api/sessions/${session}/logout`, 'POST').catch(() => null);
    },
    async sendText(chatId, text, o) {
      const r = (await api('/api/sendText', 'POST', {
        session: cfg.session || 'default',
        chatId,
        text,
        ...(o?.replyTo ? { reply_to: o.replyTo } : {}),
        // Con vista previa salvo que la persona la haya sacado en el composer (la arma el servidor de WhatsApp).
        linkPreview: o?.linkPreview !== false,
        // WAHA: los mencionados van como ids de WhatsApp ("<teléfono>@c.us"). "@all": mentions ['all'] (WAHA
        // menciona a cada participante del grupo; lib/wa-mention-all.ts).
        ...(o?.mentionAll && isGroupJid(chatId)
          ? { mentions: ['all'] }
          : o?.mentions?.length
            ? { mentions: o.mentions.slice(0, 50).map((p) => (/@lid$/i.test(p) ? p : `${p}@c.us`)) }
            : {}),
      })) as Json;
      return { id: idString(r.id) || String((r.key as Json | undefined)?.id ?? '') };
    },
    async sendMedia(chatId, media) {
      const path = media.mimetype.startsWith('image/') ? '/api/sendImage' : media.mimetype.startsWith('video/') ? '/api/sendVideo' : '/api/sendFile';
      const body = {
        session: cfg.session || 'default',
        chatId,
        file: { mimetype: media.mimetype, filename: media.filename, url: media.url },
        caption: media.caption ?? '',
      };
      // Menciones en el pie, como en sendText ("<teléfono>@c.us" o "<lid>@lid"). WAHA las acepta en sendImage,
      // sendVideo y sendFile desde la 2025.11; las anteriores ignoran el campo (sale el pie sin mención). Si un
      // WAHA rechaza el pedido por el campo (400 o 422: no salió nada), se vuelve a mandar sin menciones.
      const mentions =
        media.caption && media.mentionAll && isGroupJid(chatId)
          ? ['all']
          : media.caption && media.mentions?.length
            ? media.mentions.slice(0, 50).map((p) => (/@lid$/i.test(p) ? p : `${p}@c.us`))
            : [];
      let r: Json;
      try {
        r = (await api(path, 'POST', mentions.length ? { ...body, mentions } : body)) as Json;
      } catch (err) {
        if (!mentions.length || !(err instanceof ProviderError) || (err.httpStatus !== 400 && err.httpStatus !== 422)) throw err;
        r = (await api(path, 'POST', body)) as Json;
      }
      return { id: idString(r.id) };
    },
    async react(_chatId, messageId, emoji) {
      await api('/api/reaction', 'PUT', { session: cfg.session || 'default', messageId, reaction: emoji });
    },
    async sendPoll(chatId, poll) {
      const r = (await api('/api/sendPoll', 'POST', {
        session: cfg.session || 'default',
        chatId,
        poll: { name: poll.question, options: poll.options, multipleAnswers: poll.multi },
      })) as Json;
      return { id: idString(r.id) || String((r.key as Json | undefined)?.id ?? '') };
    },
    // POST /api/sendPollVote (MessagePollVoteRequest): el id de la encuesta como lo dio WAHA ("<fromMe>_<chat>_<id>"
    // o el id solo con GOWS) y los nombres de las opciones. Un motor que no lo implementa (NOWEB) responde 501.
    async sendPollVote(chatId, pollMessageId, options) {
      try {
        await api('/api/sendPollVote', 'POST', { session: cfg.session || 'default', chatId, pollMessageId, votes: options });
      } catch (err) {
        if (err instanceof ProviderError && err.httpStatus === 501) throw new ProviderError('unsupported', 501);
        throw err;
      }
    },
    /**
     * /api/contacts/block y /api/contacts/unblock: bloquea o desbloquea el contacto en WhatsApp, como "Bloquear" en
     * el teléfono. Un motor de WAHA que no lo tiene responde 501: "no se puede" (la info lo dice, nada queda marcado).
     */
    async blockContact(chatId, block) {
      try {
        await api(`/api/contacts/${block ? 'block' : 'unblock'}`, 'POST', { contactId: chatId, session: cfg.session || 'default' });
      } catch (err) {
        if (err instanceof ProviderError && err.httpStatus === 501) throw new ProviderError('unsupported', 501);
        throw err;
      }
    },
    sendTemplate: async () => {
      throw new ProviderError('unsupported');
    },
    listTemplates: async () => [],
    async listGroups() {
      const rows = (await api(`/api/${session}/groups`)) as unknown;
      const list = Array.isArray(rows) ? (rows as Json[]) : Object.values((rows ?? {}) as Record<string, Json>);
      return list
        .map((g) => ({
          id: idString(g.id ?? g.JID),
          name: String(g.subject ?? g.name ?? g.Name ?? ''),
          description: String(g.description ?? g.desc ?? ''),
          ...flagsOf(g),
        }))
        .filter((g) => isGroupJid(g.id));
    },
    async createGroup(name, phones) {
      const r = (await api(`/api/${session}/groups`, 'POST', { name, participants: phones.map((p) => ({ id: jid(p) })) })) as Json;
      const id = idString(r.gid ?? r.id ?? r.JID);
      if (!id) throw new ProviderError('provider_error');
      return { id, name };
    },
    async participants(groupId): Promise<Participant[]> {
      const rows = (await api(`/api/${session}/groups/${gid(groupId)}/participants`)) as Json[];
      return (Array.isArray(rows) ? rows : []).filter((p) => String(p.role ?? '') !== 'left').flatMap((p) => wahaParticipant(p));
    },
    updateParticipants(groupId, action, phones) {
      const path = { add: 'participants/add', remove: 'participants/remove', promote: 'admin/promote', demote: 'admin/demote' }[action];
      return participantCall(groupId, path, phones);
    },
    async inviteLink(groupId, revoke) {
      const r = await api(`/api/${session}/groups/${gid(groupId)}/invite-code${revoke ? '/revoke' : ''}`, revoke ? 'POST' : 'GET');
      const code = typeof r === 'string' ? r : String((r as Json).code ?? (r as Json).inviteCode ?? '');
      if (!code) throw new ProviderError('provider_error');
      return code.startsWith('http') ? code : `https://chat.whatsapp.com/${code}`;
    },
    async updateGroup(groupId, patch) {
      if (patch.name !== undefined) await api(`/api/${session}/groups/${gid(groupId)}/subject`, 'PUT', { subject: patch.name });
      if (patch.description !== undefined)
        await api(`/api/${session}/groups/${gid(groupId)}/description`, 'PUT', { description: patch.description });
    },
    async editMessage(chatId, messageId, text) {
      await api(`/api/${session}/chats/${gid(chatId)}/messages/${gid(messageId)}`, 'PUT', { text });
    },
    async deleteMessage(chatId, messageId) {
      await api(`/api/${session}/chats/${gid(chatId)}/messages/${gid(messageId)}`, 'DELETE');
    },
    async pinMessage(chatId, messageId, pin, key) {
      // WhatsApp pide una duración: la elegida (24 horas, 7 o 30 días), o 30 días. Desfijar no lleva cuerpo.
      await api(`/api/${session}/chats/${gid(chatId)}/messages/${gid(messageId)}/${pin ? 'pin' : 'unpin'}`, 'POST', pin ? { duration: key?.durationSec || WA_PIN_SECONDS } : undefined);
    },
    async forwardMessage(toChatId, _fromChatId, messageId) {
      const r = (await api('/api/forwardMessage', 'POST', { session: cfg.session || 'default', chatId: toChatId, messageId })) as Json;
      return { id: idString(r.id) || String((r.key as Json | undefined)?.id ?? '') };
    },
    async updateGroupSettings(groupId, patch) {
      const base = `/api/${session}/groups/${gid(groupId)}/settings/security`;
      if (patch.locked !== undefined) await api(`${base}/info-admin-only`, 'PUT', { adminsOnly: patch.locked });
      if (patch.announce !== undefined) await api(`${base}/messages-admin-only`, 'PUT', { adminsOnly: patch.announce });
      // WAHA no expone los mensajes temporales de un grupo.
      if (patch.ephemeral !== undefined) throw new ProviderError('unsupported');
    },
    /** /api/{session}/profile: nombre y foto; la info, /api/contacts/about del número propio (puede no estar). */
    async ownProfile(phone) {
      const r = (await api(`/api/${session}/profile`)) as Json;
      const digits = phoneDigits(phone);
      const about = digits
        ? ((await api(`/api/contacts/about?contactId=${encodeURIComponent(jid(digits))}&session=${session}`).catch(() => null)) as Json | null)
        : null;
      const pic = typeof r?.picture === 'string' && /^https:\/\//.test(r.picture) ? r.picture.slice(0, 2000) : '';
      return { name: profileText(r?.name, 100), about: profileText(about?.about, 500), pictureUrl: pic };
    },
    async updateOwnProfile(patch) {
      if (patch.name !== undefined) await api(`/api/${session}/profile/name`, 'PUT', { name: patch.name });
      if (patch.about !== undefined) await api(`/api/${session}/profile/status`, 'PUT', { status: patch.about });
      if (patch.picture === null) await api(`/api/${session}/profile/picture`, 'DELETE');
      else if (patch.picture) await api(`/api/${session}/profile/picture`, 'PUT', { file: { mimetype: patch.picture.mimetype, filename: 'profile.jpg', data: patch.picture.data } });
    },
    async setGroupPicture(groupId, image) {
      const path = `/api/${session}/groups/${gid(groupId)}/picture`;
      if (!image) await api(path, 'DELETE');
      else await api(path, 'PUT', { file: { url: image.url, mimetype: image.mimetype } });
    },
    async joinGroup(code) {
      const r = (await api(`/api/${session}/groups/join`, 'POST', { code })) as Json;
      const id = idString(r.id ?? r.gid ?? r.groupId);
      if (!id) throw new ProviderError('provider_error');
      return { id };
    },
    async leaveGroup(groupId) {
      await api(`/api/${session}/groups/${gid(groupId)}/leave`, 'POST');
    },
    verifyWebhook: verifyWahaHmac,
    parseWebhook: parseWahaWebhook,
  };
}

// ======================================================================
// Evolution API v2
// ======================================================================

export const EVOLUTION_EVENTS = [
  'MESSAGES_SET',
  'CONTACTS_UPSERT',
  'CHATS_SET',
  'MESSAGES_UPSERT',
  'MESSAGES_UPDATE',
  'MESSAGES_DELETE',
  'CONNECTION_UPDATE',
  'PRESENCE_UPDATE',
  'QRCODE_UPDATED',
  'GROUP_PARTICIPANTS_UPDATE',
  // Grupo nuevo para la cuenta (creado desde el teléfono o al incluirla otra persona): sin esto el grupo no
  // aparecía hasta su primer mensaje.
  'GROUPS_UPSERT',
  // Asunto, descripción y foto cambiados en el teléfono (groups.update). Llega con el parche 0008 de
  // infra/evolution; sin él Evolution 2.3.7 no lo manda (su filtro compara contra GROUPS_UPDATE).
  'GROUP_UPDATE',
  'CALL',
  // Archivar o desarchivar desde el teléfono (parseEvolutionWebhook: chats.update / chats.upsert). Sin estos dos,
  // lo que se archivaba en WhatsApp nunca llegaba a Inbox ni a Lines.
  'CHATS_UPDATE',
  'CHATS_UPSERT',
];

/**
 * Suma al webhook de una instancia de Evolution los eventos de EVOLUTION_EVENTS que le falten, con su
 * misma URL (la instancia se vinculó antes de sumarlos). No toca nada si ya están o si no hay webhook.
 */
/**
 * Webhook de Evolution (v2.3: /webhook/set y el alta de la instancia aceptan `headers`, que
 * Evolution manda en cada evento). Sin headers no se manda el campo.
 */
export function evolutionWebhook(url: string, headers?: Record<string, string>) {
  return { enabled: true, url, byEvents: false, base64: false, events: EVOLUTION_EVENTS, ...(headers && Object.keys(headers).length ? { headers } : {}) };
}

export async function syncEvolutionWebhook(call: (path: string, method: string, body?: unknown) => Promise<unknown>, instance: string): Promise<boolean> {
  const found = (await call(`/webhook/find/${instance}`, 'GET')) as Json | null;
  const url = typeof found?.url === 'string' ? found.url : '';
  if (!url || !/^https?:\/\//.test(url)) return false;
  const have = new Set(Array.isArray(found?.events) ? (found!.events as unknown[]).map(String) : []);
  if (EVOLUTION_EVENTS.every((e) => have.has(e))) return false;
  // Los headers registrados (el secreto) se mandan de nuevo tal cual: este arreglo solo suma eventos.
  const headers = found?.headers && typeof found.headers === 'object' && !Array.isArray(found.headers) ? (found.headers as Record<string, string>) : undefined;
  await call(`/webhook/set/${instance}`, 'POST', {
    webhook: {
      enabled: found?.enabled !== false,
      url,
      byEvents: found?.webhookByEvents === true,
      base64: found?.webhookBase64 === true,
      events: EVOLUTION_EVENTS,
      ...(headers ? { headers } : {}),
    },
  });
  return true;
}

/** Estado de una llamada de Baileys (evento CALL de Evolution) → el nuestro. */
const EVOLUTION_CALL: Record<string, CallStatus> = {
  offer: 'ringing',
  ringing: 'ringing',
  accept: 'answered',
  timeout: 'missed',
  reject: 'rejected',
  terminate: 'ended',
};

function evolutionStatus(raw: unknown): ConnectStatus {
  switch (String(raw ?? '').toLowerCase()) {
    case 'open':
      return 'connected';
    case 'connecting':
      return 'qr';
    case 'close':
      return 'disconnected';
    default:
      return 'pending';
  }
}

const EVOLUTION_ACK: Record<string, 'sent' | 'delivered' | 'read' | 'failed'> = {
  SERVER_ACK: 'sent',
  DELIVERY_ACK: 'delivered',
  READ: 'read',
  PLAYED: 'read',
  ERROR: 'failed',
};

/** Envoltorios de Baileys que traen el mensaje real adentro ({ message: {...} }). botInvokeMessage: lo que contesta Meta AI. */
const BAILEYS_WRAPPERS = ['ephemeralMessage', 'viewOnceMessage', 'viewOnceMessageV2', 'viewOnceMessageV2Extension', 'documentWithCaptionMessage', 'deviceSentMessage', 'lottieStickerMessage', 'botInvokeMessage'];

/** Saca los envoltorios (mensajes temporales, "ver una vez", documento con texto). */
function unwrapBaileys(message: Json): { message: Json; viewOnce: boolean } {
  let m = message;
  let viewOnce = false;
  for (let depth = 0; depth < 4; depth++) {
    const key = BAILEYS_WRAPPERS.find((k) => m[k] && typeof m[k] === 'object');
    if (!key) break;
    if (key.startsWith('viewOnce')) viewOnce = true;
    const inner = ((m[key] as Json).message ?? null) as Json | null;
    if (!inner || typeof inner !== 'object') break;
    m = inner;
  }
  return { message: m, viewOnce };
}

const BAILEYS_MEDIA = ['imageMessage', 'videoMessage', 'ptvMessage', 'audioMessage', 'documentMessage', 'stickerMessage'];

/**
 * Nombre de perfil que sirve para mostrar. Evolution guarda "Você" en lo que
 * manda el número y, en el historial sin nombre, los dígitos del teléfono o
 * del lid: nada de eso es un nombre.
 */
/**
 * La respuesta de /chat/fetchPrivacySettings de Evolution. Las confirmaciones de lectura vienen en
 * `readreceipts` ('all' o 'none'); algunas versiones la envuelven en { privacySettings } o { data }.
 * Otro valor o nada: null (no se sabe).
 */
export function parseEvolutionPrivacy(raw: unknown): PrivacySettings | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Json;
  const body = (r.readreceipts !== undefined ? r : (r.privacySettings ?? r.data ?? r.response ?? {})) as Json;
  const v = String(body?.readreceipts ?? '').toLowerCase();
  return v === 'all' || v === 'none' ? { readReceipts: v } : null;
}

const AUDIENCES = ['all', 'contacts', 'contact_blacklist', 'none'];

/**
 * La misma respuesta, completa (Ajustes › Privacidad): `last`, `online`, `profile`, `status`, `groupadd` y
 * `readreceipts`. Si falta uno o trae un valor que no se conoce: null (cambiarla mandaría los seis y podría pisar
 * uno que no se leyó).
 */
export function parseEvolutionFullPrivacy(raw: unknown): FullPrivacySettings | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Json;
  const body = (r.readreceipts !== undefined ? r : (r.privacySettings ?? r.data ?? r.response ?? {})) as Json;
  const v = (k: string) => String(body?.[k] ?? '').toLowerCase();
  const last = v('last');
  const online = v('online');
  const profile = v('profile');
  const status = v('status');
  const groupadd = v('groupadd');
  const readreceipts = v('readreceipts');
  if (![last, profile, status].every((x) => AUDIENCES.includes(x))) return null;
  if (online !== 'all' && online !== 'match_last_seen') return null;
  if (!['all', 'contacts', 'contact_blacklist'].includes(groupadd)) return null;
  if (readreceipts !== 'all' && readreceipts !== 'none') return null;
  return {
    last: last as FullPrivacySettings['last'],
    online,
    profile: profile as FullPrivacySettings['profile'],
    status: status as FullPrivacySettings['status'],
    groupadd: groupadd as FullPrivacySettings['groupadd'],
    readreceipts,
  };
}

/**
 * /chat/messageReceipts (parche 0014 de infra/evolution) → las confirmaciones
 * por persona: `{ receipts: [{ userJid, phone?, deliveredAt?, readAt?,
 * playedAt? }] }`, con las horas en segundos Unix. `userJid` es el teléfono
 * (`@s.whatsapp.net`) o el lid (`@lid`); `phone` es el teléfono de un lid si
 * el gateway lo sabe.
 */
export function parseEvolutionReceipts(raw: unknown): GatewayReceipt[] {
  const r = (raw && typeof raw === 'object' ? raw : {}) as Json;
  const list = Array.isArray(r.receipts) ? (r.receipts as unknown[]) : [];
  const out: GatewayReceipt[] = [];
  for (const item of list.slice(0, 2000)) {
    if (!item || typeof item !== 'object') continue;
    const x = item as Json;
    const jid = String(x.userJid ?? '');
    const user = jid.replace(/@.*$/, '').replace(/:\d+$/, '').replace(/\D/g, '');
    const lid = /@lid$/.test(jid) ? user : '';
    const phone = lid ? phoneDigits(String(x.phone ?? '')) : /@(s\.whatsapp\.net|c\.us)$/.test(jid) ? user : '';
    if (!phone && !lid) continue;
    const times = { deliveredAt: receiptTime(x.deliveredAt), readAt: receiptTime(x.readAt), playedAt: receiptTime(x.playedAt) };
    out.push({
      ...(phone ? { phone } : {}),
      ...(lid ? { lid } : {}),
      ...(times.deliveredAt ? { deliveredAt: times.deliveredAt } : {}),
      ...(times.readAt ? { readAt: times.readAt } : {}),
      ...(times.playedAt ? { playedAt: times.playedAt } : {}),
    });
  }
  return out;
}

/** Texto de un campo del perfil ('' si no es texto): el about de Evolution puede venir como { status, setAt }. */
function profileText(v: unknown, max: number): string {
  const raw = typeof v === 'string' ? v : v && typeof v === 'object' ? (v as Json).status : '';
  return typeof raw === 'string' ? raw.trim().slice(0, max) : '';
}

/**
 * El perfil propio en Evolution: nombre y foto de /instance/fetchInstances (profileName, profilePicUrl) y la info de
 * /chat/fetchProfile con el número propio (status). Lo que falta llega como ''.
 */
export function parseEvolutionOwnProfile(instanceRow: unknown, profile: unknown): OwnProfile {
  const row = (instanceRow && typeof instanceRow === 'object' ? instanceRow : {}) as Json;
  const inner = (row.instance && typeof row.instance === 'object' ? row.instance : {}) as Json;
  const p = (profile && typeof profile === 'object' ? profile : {}) as Json;
  const pic = [row.profilePicUrl, inner.profilePictureUrl, p.picture].find((v) => typeof v === 'string' && /^https:\/\//.test(v));
  return {
    name: profileText(row.profileName ?? inner.profileName ?? p.name, 100),
    about: profileText(p.status, 500),
    pictureUrl: typeof pic === 'string' ? pic.slice(0, 2000) : '',
  };
}

export function cleanPushName(raw: unknown): string {
  const s = typeof raw === 'string' ? raw.replace(/\s+/g, ' ').trim() : '';
  if (!s || /^(você|voce|you|tú|tu)$/i.test(s)) return '';
  if (/^\+?[\d\s().-]{5,}$/.test(s)) return '';
  return s.slice(0, 120);
}

interface BaileysContent {
  body: string;
  media?: { url: string; type: string; name: string; size: number; info: MediaInfo; wire?: MediaWire };
  location?: LocationInfo;
  contacts?: ContactCard[];
  replyTo?: string;
  reaction?: Json;
  /** protocolMessage: edición (texto nuevo) o borrado para todos del mensaje `target`. */
  protocol?: { kind: 'edit' | 'revoke'; target: string; body: string };
  poll?: { question: string; options: string[]; multi: boolean };
  /** Evento de WhatsApp (eventMessage): el texto es su nombre (lib/wa-event.ts). */
  waEvent?: WaEventInfo;
  forwarded?: boolean;
  /** contextInfo.forwardingScore: cuántas veces se reenvió. */
  forwardScore?: number;
  link?: LinkPreview;
  /** Ids mencionados (dígitos de teléfono o lid). */
  mentions?: string[];
}

/**
 * Vista previa de link de un extendedTextMessage (title, description,
 * matchedText o canonicalUrl, jpegThumbnail en base64). Solo http(s); la
 * miniatura, si es chica.
 */
export function linkPreviewOf(ext: Json): LinkPreview | undefined {
  const title = typeof ext.title === 'string' ? ext.title.replace(/\s+/g, ' ').trim().slice(0, 300) : '';
  const raw = String(ext.matchedText ?? ext.canonicalUrl ?? '').trim();
  const url = /^https?:\/\/\S+$/i.test(raw) ? raw.slice(0, 1000) : '';
  if (!title || !url) return undefined;
  const description = typeof ext.description === 'string' ? ext.description.replace(/\s+/g, ' ').trim().slice(0, 500) : '';
  const thumb = typeof ext.jpegThumbnail === 'string' && /^[A-Za-z0-9+/=]+$/.test(ext.jpegThumbnail) && ext.jpegThumbnail.length < 24_000 ? `data:image/jpeg;base64,${ext.jpegThumbnail}` : '';
  // La imagen grande (Maps, notas con foto): WhatsApp la sube cifrada; se baja una vez al guardar el mensaje.
  const hq = linkHqOf(ext);
  return { url, title, ...(description ? { description } : {}), ...(thumb ? { thumbnail: thumb } : {}), ...(hq ? { hq } : {}) };
}

/**
 * Texto y media de un `message` de Baileys (lo que manda o guarda Evolution).
 * `topContext`: el contextInfo que Evolution guarda afuera (y en el que
 * convierte extendedTextMessage en conversation).
 */
/**
 * El texto nuevo de una edición: el de un mensaje de texto, o el pie de una
 * foto, un video o un documento (WhatsApp manda el mensaje entero con el pie
 * cambiado: imageMessage.caption, documentMessage.caption…).
 */
export function editedText(edited: Json): string {
  if (typeof edited.conversation === 'string') return edited.conversation;
  const ext = edited.extendedTextMessage as Json | undefined;
  if (ext && typeof ext.text === 'string') return ext.text;
  for (const key of BAILEYS_MEDIA) {
    const m = edited[key] as Json | undefined;
    if (m && typeof m === 'object' && typeof m.caption === 'string') return m.caption;
  }
  return '';
}

export function baileysContent(raw: Json, topContext?: unknown): BaileysContent {
  const { message, viewOnce } = unwrapBaileys(raw);
  const proto = (message.protocolMessage ?? ((((message.editedMessage ?? {}) as Json).message ?? {}) as Json).protocolMessage) as Json | undefined;
  if (proto) {
    const target = String(((proto.key ?? {}) as Json).id ?? '');
    const type = String(proto.type ?? '').toUpperCase();
    if (target && (type === 'REVOKE' || type === '0')) return { body: '', protocol: { kind: 'revoke', target, body: '' } };
    if (target && (type === 'MESSAGE_EDIT' || type === '14')) {
      const text = editedText(unwrapBaileys((proto.editedMessage ?? {}) as Json).message);
      // Una edición sin texto que se pueda leer no borra el que había (WhatsApp no deja dejar un texto vacío).
      if (!text) return { body: '' };
      return { body: text, protocol: { kind: 'edit', target, body: text } };
    }
    return { body: '' };
  }
  // Mensaje programado de otra persona (o del teléfono propio): WhatsApp lo manda antes, cifrado
  // (conditionalRevealMessage), y la clave llega a la hora programada. Baileys 7.2.4+ (parche 0026 de infra/evolution)
  // lo vuelve a mandar entonces con el mismo id, el contenido y la hora programada. La copia cifrada no se guarda: si
  // se guardara, la buena llegaría con un id repetido y se descartaría.
  if (message.conditionalRevealMessage) return { body: '' };
  if (message.reactionMessage) return { body: '', reaction: message.reactionMessage as Json };
  // Evolution guarda el contextInfo aparte (y convierte extendedTextMessage en conversation).
  const withCtx = (out: BaileysContent, inner?: unknown): BaileysContent => {
    const ctx = ((inner && typeof inner === 'object' ? inner : topContext) ?? {}) as Json;
    const top = (topContext ?? {}) as Json;
    const stanza = ctx.stanzaId ?? top.stanzaId;
    if (stanza) out.replyTo = String(stanza);
    if (ctx.isForwarded === true || top.isForwarded === true) {
      out.forwarded = true;
      const score = forwardScoreOf(ctx.forwardingScore ?? top.forwardingScore);
      if (score) out.forwardScore = score;
    }
    const mentions = mentionIds(ctx.mentionedJid ?? top.mentionedJid);
    if (mentions.length) out.mentions = mentions;
    return out;
  };
  if (typeof message.conversation === 'string') return withCtx({ body: message.conversation });
  const ext = message.extendedTextMessage as Json | undefined;
  if (ext) {
    const link = linkPreviewOf(ext);
    return withCtx({ body: String(ext.text ?? ''), ...(link ? { link } : {}) }, ext.contextInfo);
  }
  const pollMsg = (message.pollCreationMessage ?? message.pollCreationMessageV2 ?? message.pollCreationMessageV3) as Json | undefined;
  if (pollMsg) {
    const options = (Array.isArray(pollMsg.options) ? (pollMsg.options as Json[]) : []).map((o) => String(o.optionName ?? '')).filter(Boolean);
    const question = String(pollMsg.name ?? '');
    return withCtx({ body: question, poll: { question, options, multi: Number(pollMsg.selectableOptionsCount ?? 1) !== 1 } }, pollMsg.contextInfo);
  }
  const eventMsg = message.eventMessage as Json | undefined;
  if (eventMsg && typeof eventMsg === 'object') {
    const waEvent = eventFrom(eventMsg);
    if (waEvent) return withCtx({ body: waEvent.name, waEvent }, eventMsg.contextInfo);
  }
  const replyOf = (m: Json) => withCtx({ body: '' }, m.contextInfo).replyTo;
  for (const key of BAILEYS_MEDIA) {
    const m = message[key] as Json | undefined;
    if (m && typeof m === 'object') {
      const info = infoFromBaileys(key, m, viewOnce);
      const fallbackType = info.kind === 'voice' ? 'audio/ogg' : info.kind === 'sticker' ? 'image/webp' : key === 'documentMessage' ? 'application/octet-stream' : key.replace('Message', '');
      const name = String(m.fileName ?? (key === 'documentMessage' ? (m.title ?? '') : ''));
      return withCtx(
        {
          body: String(m.caption ?? ''),
          // La URL de WhatsApp está cifrada: el archivo se baja después por el gateway (fetchMedia).
          media: (() => {
            const wire = mediaWireOf(key, m);
            return { url: '', type: String(m.mimetype ?? '') || fallbackType, name: name.slice(0, 200), size: byteLength(m.fileLength), info, ...(wire ? { wire } : {}) };
          })(),
        },
        m.contextInfo,
      );
    }
  }
  for (const key of ['locationMessage', 'liveLocationMessage']) {
    const m = message[key] as Json | undefined;
    if (m && typeof m === 'object') {
      const location = locationFrom(m, key === 'liveLocationMessage');
      if (location) return { body: String(m.comment ?? ''), location, replyTo: replyOf(m) };
    }
  }
  const contact = message.contactMessage as Json | undefined;
  if (contact && typeof contact === 'object') {
    return { body: '', contacts: [parseVcard(String(contact.vcard ?? ''), String(contact.displayName ?? ''))], replyTo: replyOf(contact) };
  }
  const many = message.contactsArrayMessage as Json | undefined;
  if (many && typeof many === 'object') {
    const list = Array.isArray(many.contacts) ? (many.contacts as Json[]) : [];
    const contacts = list.slice(0, 20).map((c) => parseVcard(String(c.vcard ?? ''), String(c.displayName ?? '')));
    return { body: '', contacts, replyTo: replyOf(many) };
  }
  // "Ver una vez" sin contenido (WhatsApp no lo entrega a dispositivos vinculados): queda el aviso.
  if (viewOnce) return { body: '', media: { url: '', type: 'image', name: '', size: 0, info: { kind: 'image', viewOnce: true } } };
  return { body: '' };
}

/**
 * Media de un mensaje recibido. "evo:<id>": se baja después y se guarda en
 * nuestro storage (ver storeInboundMedia), también la que se mandó desde el
 * teléfono (fromMe). Más grande que el tope o "ver una vez": queda el tipo, el
 * nombre y los datos, sin bajarlo.
 */
function inboundEvolutionMedia(
  media: { type: string; name: string; size: number; info: MediaInfo; wire?: MediaWire },
  id: string,
  remoteJid: string,
  fromMe: boolean,
): NonNullable<Extract<InboundEvent, { type: 'message' }>['media']> {
  // Un sticker Lottie (application/was) se baja como los demás y el navegador lo dibuja con lottie-web
  // (components/groups/wa/LottieSticker.tsx). Evolution no abre el envoltorio lottieStickerMessage al buscarlo por la
  // key: sin la clave del archivo (wire) para pedirlo directo, queda el lugar del sticker.
  const fetchable = media.size <= MAX_INBOUND_MEDIA && !media.info.viewOnce && (!media.info.lottie || Boolean(media.wire));
  return {
    url: fetchable ? `evo:${id}` : '',
    type: media.type,
    name: media.name,
    info: media.info,
    ...(fetchable ? { fetchRef: { providerMessageId: id, chatId: remoteJid, fromMe, ...(media.wire ? { wire: media.wire } : {}) } } : {}),
  };
}

/**
 * Un mensaje de una conversación con Meta AI (un "@bot"): WhatsApp lo marca con botMetadata o botMessageSecret en
 * messageContextInfo, lo envuelve en botInvokeMessage, o (historial) trae botMessageInvokerJid / botTargetId. Un
 * mensaje reenviado de Meta AI a otro chat no cuenta (lleva forwardedAiBotMessageInfo, no estas marcas).
 */
export function isBotTraffic(m: Json): boolean {
  if (isBotJid(String(((m.key ?? {}) as Json).remoteJid ?? ''))) return true;
  const msg = (m.message ?? {}) as Json;
  const ctx = (msg.messageContextInfo ?? m.messageContextInfo ?? {}) as Json;
  if ((ctx.botMetadata && typeof ctx.botMetadata === 'object') || ctx.botMessageSecret) return true;
  if (msg.botInvokeMessage && typeof msg.botInvokeMessage === 'object') return true;
  return (typeof m.botMessageInvokerJid === 'string' && m.botMessageInvokerJid !== '') || (typeof m.botTargetId === 'string' && m.botTargetId !== '');
}

/** Estado de entrega de un mensaje guardado por Evolution (status o el último MessageUpdate). */
function storedStatus(m: Json): 'sent' | 'delivered' | 'read' | undefined {
  const rank = { sent: 1, delivered: 2, read: 3 } as const;
  let best: 'sent' | 'delivered' | 'read' | undefined;
  const consider = (raw: unknown) => {
    const st = EVOLUTION_ACK[String(raw ?? '').toUpperCase()];
    if (st && st !== 'failed' && (!best || rank[st] > rank[best])) best = st;
  };
  consider(m.status);
  for (const u of Array.isArray(m.MessageUpdate) ? (m.MessageUpdate as Json[]) : []) consider(u.status);
  return best;
}

/**
 * Un mensaje de Evolution (webhook messages.upsert / messages.set, o un
 * registro de findMessages) → eventos. `history`: viene del historial.
 */
/** Cuánto dura un pin en WhatsApp: 30 días, lo más que deja el teléfono (lo mismo que se le pide a WAHA). */
export const WA_PIN_SECONDS = 2592000;

/**
 * Cuerpo de /message/sendPin (parche 0016). El gateway busca la key del mensaje en su base; `fromMe` y `participant`
 * (quien lo mandó en un grupo, como jid) sirven si no lo tiene guardado.
 */
export function evolutionPinBody(chatId: string, messageId: string, pin: boolean, key?: PinKey): Json {
  const sender = key && !key.fromMe && isGroupJid(chatId) ? String(key.sender ?? '') : '';
  const participant = /@lid$/.test(sender) ? sender : /^\d{5,20}$/.test(sender) ? `${sender}@s.whatsapp.net` : '';
  return {
    number: chatId,
    key: { id: messageId, ...(key ? { fromMe: key.fromMe } : {}), ...(participant ? { participant } : {}) },
    pin,
    ...(pin ? { duration: key?.durationSec || WA_PIN_SECONDS } : {}),
  };
}

/**
 * Un pin hecho en el teléfono (o por otra persona del chat): pinInChatMessage con la key del mensaje y el tipo
 * (1 o PIN_FOR_ALL fija, 2 o UNPIN_FOR_ALL desfija). null si no es un pin.
 */
export function pinInChatOf(message: Json): { target: string; pinned: boolean; durationSec?: number } | null {
  const p = message.pinInChatMessage as Json | undefined;
  if (!p || typeof p !== 'object') return null;
  const target = String(((p.key ?? {}) as Json).id ?? '');
  const type = String(p.type ?? '').toUpperCase();
  const pinned = type === '1' || type === 'PIN_FOR_ALL' ? true : type === '2' || type === 'UNPIN_FOR_ALL' ? false : null;
  if (!target || pinned === null) return null;
  // Cuánto dura (24 horas, 7 o 30 días): WhatsApp la manda en messageContextInfo.messageAddOnDurationInSecs.
  const dur = Number(((message.messageContextInfo ?? {}) as Json).messageAddOnDurationInSecs);
  return { target, pinned, ...(pinned && Number.isFinite(dur) && dur > 0 && dur <= 2592000 ? { durationSec: Math.round(dur) } : {}) };
}

/**
 * encEventResponseMessage de Evolution → event_response. undefined: no es una respuesta a un evento; null: lo es pero
 * no se sabe qué respondió (sin el parche 0019, o no se pudo descifrar) o de quién.
 */
export function eventResponseEvent(
  m: Json,
  chatId: string,
  who: { fromMe: boolean; isGroup: boolean; participant: string; pushName: string; senderLid: string },
): InboundEvent | null | undefined {
  const enc = unwrapBaileys((m.message ?? {}) as Json).message.encEventResponseMessage as Json | undefined;
  if (!enc || typeof enc !== 'object') return undefined;
  const target = String(((enc.eventCreationMessageKey ?? {}) as Json).id ?? '');
  const response = eventResponseOf(((enc.zsResponse ?? {}) as Json).response);
  if (!target || !response) return null;
  const ts = Number(m.messageTimestamp);
  const at = Number.isFinite(ts) && ts > 0 ? { at: new Date(ts > 1e12 ? ts : ts * 1000).toISOString() } : {};
  const base = { type: 'event_response' as const, chatId, eventProviderMessageId: target, response, ...at };
  if (who.fromMe) return { ...base, voterPhone: '', voterName: '', fromMe: true };
  const voterPhone = phoneDigits(who.isGroup ? who.participant : chatId);
  const voterLid = who.senderLid || lidDigits(who.isGroup ? who.participant : chatId);
  if (!voterPhone && !voterLid) return null;
  return { ...base, voterPhone, voterName: who.pushName, ...(voterLid ? { voterLid } : {}) };
}

/**
 * secretEncryptedMessage de Evolution → event_edit. undefined: no es un mensaje cifrado con el secreto de otro; null:
 * lo es pero no se sabe qué dice (sin el parche 0021, otro tipo de cambio, o no se pudo descifrar).
 */
export function eventEditEvent(m: Json, chatId: string): InboundEvent | null | undefined {
  const enc = unwrapBaileys((m.message ?? {}) as Json).message.secretEncryptedMessage as Json | undefined;
  if (!enc || typeof enc !== 'object') return undefined;
  const target = String(((enc.targetMessageKey ?? {}) as Json).id ?? '');
  const edited = ((enc.zsEventEdit ?? {}) as Json).eventMessage as Json | undefined;
  const waEvent = edited && typeof edited === 'object' ? eventFrom(edited) : null;
  if (!target || !waEvent) return null;
  const ts = Number(m.messageTimestamp);
  const at = Number.isFinite(ts) && ts > 0 ? { at: new Date(ts > 1e12 ? ts : ts * 1000).toISOString() } : {};
  return { type: 'event_edit', chatId, eventProviderMessageId: target, waEvent, ...at };
}

/** Fondo ARGB de WhatsApp (número sin signo o string) → #rrggbb; '' si no se puede leer. */
export function argbToHex(raw: unknown): string {
  const n = typeof raw === 'string' && /^\d+$/.test(raw) ? Number(raw) : typeof raw === 'number' ? raw : NaN;
  if (!Number.isFinite(n) || n < 0 || n > 0xffffffff) return '';
  return `#${(Math.floor(n) & 0xffffff).toString(16).padStart(6, '0')}`;
}

/**
 * Un mensaje de "status@broadcast" (un estado de WhatsApp) → story. Texto (con su fondo), foto o video con su pie; el
 * borrado de un estado llega como revoke. Lo demás (reacciones a un estado, stubs) no se guarda.
 */
export function evolutionStoryEvents(m: Json, id: string): InboundEvent[] {
  const key = (m.key ?? {}) as Json;
  const fromMe = key.fromMe === true;
  const participant = pnJid(String(key.participant ?? m.participant ?? ''), key.participantAlt, key.participantPn, m.participantPn);
  const authorPhone = fromMe ? '' : phoneDigits(participant);
  const authorLid = fromMe ? '' : firstLid(key.participant, m.participant, key.participantAlt, key.participantLid, m.participantLid);
  if (!fromMe && !authorPhone && !authorLid) return [];
  const raw = (m.message ?? {}) as Json;
  const content = baileysContent(raw, m.contextInfo);
  const ts = Number(m.messageTimestamp);
  const timestamp = Number.isFinite(ts) && ts > 0 ? new Date(ts > 1e12 ? ts : ts * 1000).toISOString() : undefined;
  const base = { type: 'story' as const, chatId: 'status@broadcast', providerMessageId: id, fromMe, authorPhone, ...(authorLid ? { authorLid } : {}), authorName: fromMe ? '' : cleanPushName(m.pushName), ...(timestamp ? { timestamp } : {}) };
  if (content.protocol?.kind === 'revoke') return [{ ...base, providerMessageId: content.protocol.target, kind: 'text', body: '', revoked: true }];
  if (content.protocol || content.reaction) return [];
  if (content.media) {
    const kind = content.media.info.kind === 'video' || content.media.type.startsWith('video/') ? 'video' : content.media.info.kind === 'image' || content.media.type.startsWith('image/') ? 'image' : null;
    if (!kind) return [];
    const media = inboundEvolutionMedia(content.media, id, 'status@broadcast', fromMe);
    return [{ ...base, kind, body: content.body.slice(0, 2000), media: { type: media.type, ...(media.fetchRef ? { fetchRef: media.fetchRef } : {}) } }];
  }
  if (!content.body) return [];
  const ext = (unwrapBaileys(raw).message.extendedTextMessage ?? {}) as Json;
  const bg = argbToHex(ext.backgroundArgb);
  return [{ ...base, kind: 'text', body: content.body.slice(0, 2000), ...(bg ? { bg } : {}) }];
}

export function evolutionMessageEvents(m: Json, history = false): InboundEvent[] {
  const key = (m.key ?? {}) as Json;
  // Chats con id "@lid": se usa el id con teléfono cuando Evolution lo da.
  const chatId = pnJid(String(key.remoteJid ?? ''), key.remoteJidAlt, key.senderPn, m.senderPn, m.remoteJidAlt);
  const id = String(key.id ?? '');
  // Los estados (historias de 24 h): van a lib/wa-statuses.ts, nunca a un chat. Los del historial no (ya pueden haber vencido).
  if (chatId === 'status@broadcast' && id) return history ? [] : evolutionStoryEvents(m, id);
  if (!chatId || !id || chatId === 'status@broadcast' || /@(broadcast|newsletter)$/.test(chatId)) return [];
  const isGroup = isGroupJid(chatId);
  const fromMe = key.fromMe === true;
  const participant = pnJid(String(key.participant ?? m.participant ?? ''), key.participantAlt, key.participantPn, m.participantPn);
  const pushName = fromMe ? '' : cleanPushName(m.pushName);
  // El lid de quien manda (y del chat 1:1), cuando WhatsApp lo da: con él se nombran las menciones "@<lid>".
  const senderLid = fromMe
    ? ''
    : isGroup
      ? firstLid(key.participant, m.participant, key.participantAlt, key.participantLid, m.participantLid)
      : firstLid(key.remoteJid, key.remoteJidAlt, key.senderLid, m.senderLid);
  const chatLid = isGroup ? '' : firstLid(key.remoteJid, key.remoteJidAlt, key.senderLid, m.senderLid);
  // Quién hizo lo que dice un aviso: la cuenta, quien escribe en el grupo o la otra persona del 1:1.
  const actor = fromMe ? 'me' : noticePerson(isGroup ? participant || (senderLid ? `${senderLid}@lid` : '') : chatId);
  const evTsRaw = Number(m.messageTimestamp);
  const noticeAt = Number.isFinite(evTsRaw) && evTsRaw > 0 ? { at: new Date(evTsRaw > 1e12 ? evTsRaw : evTsRaw * 1000).toISOString() } : {};
  // Un mensaje de sistema de WhatsApp (stub, sin `message`): parche 0025 de infra/evolution (lib/wa-system-notices.ts).
  if (!m.message && m.messageStubType !== undefined && m.zsUndecryptable !== true) {
    const notice = noticeFromStub(m.messageStubType, m.messageStubParameters, actor, isGroup);
    return notice ? [{ type: 'notice', chatId, providerMessageId: id, notice, ...noticeAt, ...(history ? { history: true } : {}) }] : [];
  }
  // Mensajes temporales en un 1:1 (protocolMessage EPHEMERAL_SETTING): el aviso.
  const ephemeral = noticeFromProtocol(unwrapBaileys((m.message ?? {}) as Json).message.protocolMessage, actor);
  if (ephemeral) return [{ type: 'notice', chatId, providerMessageId: id, notice: ephemeral, ...noticeAt, ...(history ? { history: true } : {}) }];
  const pollUpdate = ((m.message ?? {}) as Json).pollUpdateMessage as Json | undefined;
  if (pollUpdate) {
    // Evolution (2.3.x, MESSAGES_UPSERT) manda el voto descifrado en vote.selectedOptions: los nombres de las opciones
    // (si no lo pudo descifrar, no trae la lista). El propio (fromMe: votado en el teléfono) también cuenta, como el
    // de la cuenta. Quién votó: el teléfono si WhatsApp lo da (participantAlt), y su lid para la libreta.
    const target = String(((pollUpdate.pollCreationMessageKey ?? {}) as Json).id ?? '');
    const vote = (pollUpdate.vote ?? m.pollVote ?? {}) as Json;
    const selected = Array.isArray(vote.selectedOptions) ? (vote.selectedOptions as Array<string | number>) : null;
    if (!target || !selected) return [];
    if (fromMe) return [{ type: 'poll_vote', chatId, pollProviderMessageId: target, voterPhone: '', voterName: '', fromMe: true, options: selected }];
    const voterLid = senderLid || lidDigits(isGroup ? participant : chatId);
    return [
      {
        type: 'poll_vote',
        chatId,
        pollProviderMessageId: target,
        voterPhone: phoneDigits(isGroup ? participant : chatId),
        voterName: pushName,
        ...(voterLid ? { voterLid } : {}),
        options: selected,
      },
    ];
  }
  // La respuesta a un evento (Voy, Quizás, No voy): con el parche 0019 llega descifrada en zsResponse; sin él (o si
  // el servidor no la pudo descifrar) no dice nada y no es un mensaje del chat.
  const rsvp = eventResponseEvent(m, chatId, { fromMe, isGroup, participant, pushName, senderLid });
  if (rsvp !== undefined) return rsvp ? [rsvp] : [];
  // Un evento cambiado o cancelado después de mandarlo: con el parche 0021 llega descifrado en zsEventEdit.
  const evEdit = eventEditEvent(m, chatId);
  if (evEdit !== undefined) return evEdit ? [evEdit] : [];
  // Un pin hecho en el teléfono o por otra persona del chat (el del historial no: puede haber vencido).
  const pinIn = pinInChatOf(unwrapBaileys((m.message ?? {}) as Json).message);
  if (pinIn) {
    if (history) return [];
    const pinTs = Number(m.messageTimestamp);
    return [
      {
        type: 'pin',
        chatId,
        providerMessageId: pinIn.target,
        pinned: pinIn.pinned,
        ...(pinIn.durationSec ? { durationSec: pinIn.durationSec } : {}),
        ...(actor ? { by: actor } : {}),
        ...(Number.isFinite(pinTs) && pinTs > 0 ? { at: new Date(pinTs > 1e12 ? pinTs : pinTs * 1000).toISOString() } : {}),
      },
    ];
  }
  const content = baileysContent((m.message ?? {}) as Json, m.contextInfo);
  const sender = isGroup ? participant : fromMe ? '' : chatId;
  // Cuándo pasó (segundos): las ediciones y reacciones lo llevan para no pisar una más nueva con una vieja.
  const evTs = Number(m.messageTimestamp);
  const at = Number.isFinite(evTs) && evTs > 0 ? { at: new Date((evTs > 1e12 ? evTs : evTs * 1000)).toISOString() } : {};
  if (content.protocol) {
    return [
      content.protocol.kind === 'edit'
        ? { type: 'edit', chatId, providerMessageId: content.protocol.target, body: content.protocol.body, ...at }
        : { type: 'revoke', chatId, providerMessageId: content.protocol.target },
    ];
  }
  if (content.reaction) {
    const target = ((content.reaction.key ?? {}) as Json).id;
    if (!target) return [];
    return [
      {
        type: 'reaction',
        chatId,
        targetProviderMessageId: String(target),
        emoji: String(content.reaction.text ?? ''),
        senderPhone: phoneDigits(sender),
        senderName: pushName,
        fromMe,
        ...at,
      },
    ];
  }
  // Mensajes de sistema sin contenido (cambios de clave, avisos de cifrado): no son parte de la conversación.
  if (!content.body && !content.media && !content.poll && !content.location && !content.contacts?.length) return [];
  const ts = Number(m.messageTimestamp);
  const out: InboundEvent = {
    type: 'message',
    chatId,
    isGroup,
    fromMe,
    senderPhone: phoneDigits(sender),
    senderName: pushName,
    providerMessageId: id,
    body: content.body,
    media: content.media ? inboundEvolutionMedia(content.media, id, String(key.remoteJid ?? chatId), fromMe) : undefined,
    ...(content.location ? { location: content.location } : {}),
    ...(content.contacts?.length ? { contacts: content.contacts } : {}),
    replyToProviderId: content.replyTo,
    timestamp: Number.isFinite(ts) && ts > 0 ? new Date(ts * 1000).toISOString() : undefined,
    ...(history ? { history: true } : {}),
    ...(fromMe ? { status: storedStatus(m) } : {}),
    ...(content.poll ? { poll: content.poll } : {}),
    ...(content.waEvent ? { waEvent: content.waEvent } : {}),
    ...(content.forwarded ? { forwarded: true } : {}),
    ...(content.forwarded && content.forwardScore ? { forwardingScore: content.forwardScore } : {}),
    ...(content.link ? { link: content.link } : {}),
    ...(content.mentions?.length ? { mentions: content.mentions } : {}),
    ...(senderLid ? { senderLid } : {}),
    ...(chatLid ? { chatLid } : {}),
    ...(!isGroup && isBotTraffic(m) ? { bot: true } : {}),
  };
  return [out];
}

/**
 * Contactos de Evolution (contacts.upsert / findContacts) → nombre y foto por
 * chat. Con Baileys 7 un contacto puede venir por su lid con el teléfono
 * aparte (phoneNumber) o al revés (lid): esa equivalencia también viaja.
 */
export function evolutionContactEvents(rows: Json[]): InboundEvent[] {
  const out: InboundEvent[] = [];
  for (const c of rows) {
    const jid = String(c.remoteJid ?? c.id ?? '');
    if (!jid || !/@(s\.whatsapp\.net|g\.us|lid)$/.test(jid)) continue;
    const name = cleanPushName(c.pushName ?? c.name ?? c.notify ?? c.verifiedName);
    // El nombre de la libreta del teléfono, cuando el servidor lo manda aparte del de perfil.
    const saved = typeof c.pushName === 'string' && c.name !== c.pushName ? cleanPushName(c.name) : '';
    const pictureUrl = typeof c.profilePicUrl === 'string' && /^https:\/\//.test(c.profilePicUrl) ? c.profilePicUrl : '';
    const group = isGroupJid(jid);
    const lid = group ? '' : firstLid(jid, c.lid, c.remoteJidAlt, c.jid);
    let phone = group ? '' : phoneDigits(jid);
    if (!group && !phone) {
      for (const alt of [c.phoneNumber, c.jid, c.remoteJidAlt, c.senderPn]) {
        const d = typeof alt === 'string' && !isLidJid(alt) ? phoneDigits(alt) : '';
        if (d.length >= 8 && d.length <= 15) {
          phone = d;
          break;
        }
      }
    }
    const mapping = !!lid && !!phone;
    if (!name && !pictureUrl && !mapping) continue;
    out.push({
      type: 'contact',
      chatId: jid,
      ...(name ? { name } : {}),
      ...(pictureUrl ? { pictureUrl } : {}),
      ...(saved && saved !== name ? { saved } : {}),
      ...(lid ? { lid } : {}),
      ...(lid && phone ? { phone } : {}),
    });
  }
  return out;
}

const PRESENCE_STATES = new Set(['composing', 'recording', 'available', 'unavailable', 'paused']);

/**
 * PRESENCE_UPDATE de Evolution (Baileys): { id, presences: { [jid]: { lastKnownPresence } } }.
 * En un grupo, cada participante trae la suya: gana quien escribe o graba.
 */
export function evolutionPresence(d: Json): InboundEvent[] {
  const chatId = String(d.id ?? '');
  if (!/@(s\.whatsapp\.net|g\.us|lid)$/.test(chatId)) return [];
  const presences = (d.presences && typeof d.presences === 'object' ? d.presences : {}) as Record<string, Json>;
  let best: { who: string; state: string } | null = null;
  for (const [jid, p] of Object.entries(presences)) {
    const state = String((p ?? {}).lastKnownPresence ?? '');
    if (!PRESENCE_STATES.has(state)) continue;
    // En los grupos casi todos llegan por lid: se guarda "<dígitos>@lid" (la libreta lo resuelve a nombre o teléfono).
    const who = /@lid$/.test(jid) ? `${lidDigits(jid)}@lid` : phoneDigits(jid);
    if (!best || ((state === 'composing' || state === 'recording') && best.state !== 'composing' && best.state !== 'recording')) best = { who, state };
  }
  if (!best) return [];
  return [{ type: 'presence', chatId, who: isGroupJid(chatId) ? best.who : '', state: best.state as 'composing' }];
}

/**
 * Cuerpo de /chat/archiveChat (Evolution v2). Evolution pasa `lastMessage`
 * tal cual a Baileys (chatModify), que arma la acción de app-state que
 * sincroniza el teléfono:
 * - `key` completa: id y remoteJid no vacíos (si no, Evolution responde 400 o
 *   Baileys "Incomplete key"); en un grupo, un mensaje ajeno lleva
 *   `participant`;
 * - `messageTimestamp` en segundos: si falta, Evolution pone Date.now() (en
 *   milisegundos) y la acción sale con una hora inválida;
 * - el chat sale de `key.remoteJid`, así que va el id del chat.
 * Sin un mensaje de referencia usable se manda solo { chat, archive } (Evolution
 * lo busca en su base).
 */
/** La respuesta de /chat/appState (parche 0010) normalizada; null si no tiene la forma esperada. */
export function evolutionArchiveHealth(raw: unknown): ArchiveHealthProbe | null {
  const r = (raw && typeof raw === 'object' ? ((raw as Json).response ?? raw) : null) as Json | null;
  if (!r || typeof r !== 'object' || typeof r.hasKey !== 'boolean') return null;
  const versions = (r.versions ?? {}) as Json;
  const low = versions.regular_low;
  return {
    connection: String(r.connection ?? ''),
    hasKeyId: r.hasKeyId === true,
    hasKey: r.hasKey === true,
    missingKeys: Math.max(0, Number(r.missingKeys) || 0),
    regularLow: typeof low === 'number' && Number.isFinite(low) ? low : null,
  };
}

export function evolutionArchiveBody(chatId: string, archive: boolean, last?: ArchiveRef): Record<string, unknown> {
  const body: Record<string, unknown> = { chat: chatId, archive };
  if (!last?.id || !chatId) return body;
  const raw = Number(last.timestamp);
  // Hora en segundos aunque venga en milisegundos.
  const ts = Number.isFinite(raw) && raw > 0 ? Math.floor(raw > 1e12 ? raw / 1000 : raw) : 0;
  if (!ts) return body;
  const group = isGroupJid(chatId);
  if (group && !last.fromMe && !last.participant) return body;
  const key: Record<string, unknown> = { remoteJid: chatId, fromMe: !!last.fromMe, id: last.id };
  if (group && !last.fromMe && last.participant) key.participant = last.participant;
  body.lastMessage = { key, messageTimestamp: ts };
  return body;
}

/**
 * Un mensaje que WhatsApp entregó y Evolution no pudo descifrar (parche 0002 de
 * infra/evolution: MESSAGES_UPSERT sin `message`, con `zsUndecryptable: true`)
 * → `missing`. Sin el parche esos mensajes no llegan y esto nunca aparece.
 */
export function evolutionMissingEvent(m: Json): InboundEvent | null {
  if (m.zsUndecryptable !== true) return null;
  const key = (m.key ?? {}) as Json;
  const chatId = pnJid(String(key.remoteJid ?? ''), key.remoteJidAlt, key.senderPn, m.senderPn);
  const messageId = String(key.id ?? '');
  if (!chatId || !messageId || /@(broadcast|newsletter)$/.test(chatId)) return null;
  const ts = Number(m.messageTimestamp);
  return {
    type: 'missing',
    chatId,
    messageId,
    fromMe: key.fromMe === true,
    ...(Number.isFinite(ts) && ts > 0 ? { timestamp: new Date((ts > 1e12 ? ts : ts * 1000)).toISOString() } : {}),
  };
}

/** Webhook de Evolution API → eventos normalizados. */
export function parseEvolutionWebhook(body: unknown): InboundEvent[] {
  const b = (body ?? {}) as Json;
  const event = String(b.event ?? '').toLowerCase().replace(/_/g, '.');
  const d = (b.data ?? {}) as Json;
  switch (event) {
    case 'messages.upsert':
    case 'messages.set': {
      // messages.set: el historial que WhatsApp manda al vincular (se guarda sin avisos).
      const history = event === 'messages.set';
      const rows = Array.isArray(d) ? (d as Json[]) : Array.isArray(d.messages) ? (d.messages as Json[]) : [d];
      return rows.flatMap((m) => {
        const missing = history ? null : evolutionMissingEvent(m);
        return missing ? [missing] : evolutionMessageEvents(m, history);
      });
    }
    case 'contacts.upsert':
    case 'contacts.update':
    case 'contacts.set':
      return evolutionContactEvents(Array.isArray(d) ? (d as Json[]) : [d]);
    case 'chats.update': {
      // Archivar o desarchivar desde el teléfono: la fila trae `archived` (o `archive`).
      // Marcar como leído o no leído desde el teléfono: `unreadCount` 0 o -1 (lib/wa-phone-read.ts). Un número
      // positivo es la cuenta que WhatsApp lleva por cada mensaje que llega: esa la llevamos acá.
      const rows = Array.isArray(d) ? (d as Json[]) : [d];
      return rows.flatMap((c): InboundEvent[] => {
        const jid = String(c.remoteJid ?? c.id ?? '');
        if (!jid || /@(broadcast|newsletter)$/.test(jid)) return [];
        const flag = typeof c.archived === 'boolean' ? c.archived : typeof c.archive === 'boolean' ? c.archive : null;
        const out: InboundEvent[] = flag !== null ? [{ type: 'archive', chatId: jid, archived: flag }] : [];
        if (typeof c.unreadCount === 'number' && c.unreadCount <= 0) out.push({ type: 'read', chatId: jid, read: c.unreadCount === 0 });
        return out;
      });
    }
    case 'chats.set':
    case 'chats.upsert': {
      // Solo los grupos traen un nombre confiable acá (en los 1:1 Evolution pone el pushName del último mensaje, que puede ser el nuestro).
      const rows = Array.isArray(d) ? (d as Json[]) : [d];
      const names = rows
        .filter((c) => isGroupJid(String(c.remoteJid ?? c.id ?? '')) && cleanPushName(c.name))
        .map((c) => ({ type: 'contact' as const, chatId: String(c.remoteJid ?? c.id), name: cleanPushName(c.name) }));
      // CHATS_SET lo atiende ingestHistoryChats (con el resto de los datos del chat); CHATS_UPSERT trae el estado de archivado de a un chat.
      const flags: InboundEvent[] =
        event === 'chats.upsert'
          ? rows.flatMap((c): InboundEvent[] => {
              const jid = String(c.remoteJid ?? c.id ?? '');
              const flag = typeof c.archived === 'boolean' ? c.archived : typeof c.archive === 'boolean' ? c.archive : null;
              return jid && flag !== null && !/@(broadcast|newsletter)$/.test(jid) ? [{ type: 'archive', chatId: jid, archived: flag }] : [];
            })
          : [];
      return [...names, ...flags];
    }
    case 'messages.update': {
      const rows = Array.isArray(d) ? (d as Json[]) : [d];
      const out: InboundEvent[] = [];
      for (const u of rows) {
        const st = EVOLUTION_ACK[String(u.status ?? '').toUpperCase()];
        const id = String(u.keyId ?? ((u.key ?? {}) as Json).id ?? '');
        // La confirmación de un chat 1:1 que vino solo por lid: con ella se aprende de quién es ese lid.
        const sk = (u.key ?? {}) as Json;
        const rj = pnJid(String(u.remoteJid ?? sk.remoteJid ?? ''), sk.remoteJidAlt, u.remoteJidAlt);
        // PLAYED (un audio escuchado) llega como 'read' con la marca: la Info del mensaje lo muestra aparte.
        const played = String(u.status ?? '').toUpperCase() === 'PLAYED';
        if (st && id) out.push({ type: 'status', providerMessageId: id, status: st, ...(isLidJid(rj) ? { chatId: rj } : {}), ...(played ? { played: true } : {}) });
        // Resultado agregado de una encuesta: [{ name, voters: [jid] }] → un voto por persona. Evolution lo arma con
        // getAggregateVotesInPollMessage sobre el voto que acaba de llegar (el mismo que trae MESSAGES_UPSERT), sin
        // el id propio: un voto propio sale sin jid y no se cuenta acá (lo trae el upsert). Un jid "@lid" va como lid
        // (la libreta lo pasa al teléfono): si no, el mismo voto quedaba dos veces, por teléfono y por lid.
        const agg = Array.isArray(u.pollUpdates) ? (u.pollUpdates as Json[]) : null;
        if (agg && id) {
          const byVoter = new Map<string, string[]>();
          for (const opt of agg) {
            for (const v of Array.isArray(opt.voters) ? (opt.voters as unknown[]) : []) {
              const jid = idString(v);
              const key = phoneDigits(jid) ? `p:${phoneDigits(jid)}` : lidDigits(jid) ? `l:${lidDigits(jid)}` : '';
              if (!key) continue;
              byVoter.set(key, [...(byVoter.get(key) ?? []), String(opt.name ?? '')]);
            }
          }
          const uk = (u.key ?? {}) as Json;
          const chatId = pnJid(String(u.remoteJid ?? uk.remoteJid ?? ''), uk.remoteJidAlt, u.remoteJidAlt);
          for (const [key, options] of byVoter) {
            const digits = key.slice(2);
            out.push({ type: 'poll_vote', chatId, pollProviderMessageId: id, voterPhone: key.startsWith('p:') ? digits : '', voterName: '', ...(key.startsWith('l:') ? { voterLid: digits } : {}), options });
          }
        }
      }
      return out;
    }
    case 'messages.delete': {
      const key = ((d.key ?? d) as Json) ?? {};
      const id = String(key.id ?? '');
      // Como en los mensajes: el teléfono puede venir en remoteJidAlt o en senderPn (según la versión).
      const chatId = pnJid(String(key.remoteJid ?? ''), key.remoteJidAlt, key.senderPn, d.remoteJidAlt, d.senderPn);
      return id && chatId ? [{ type: 'revoke', chatId, providerMessageId: id }] : [];
    }
    case 'call': {
      const rows = Array.isArray(d) ? (d as Json[]) : [d];
      const out: InboundEvent[] = [];
      for (const c of rows) {
        const status = EVOLUTION_CALL[String(c.status ?? '').toLowerCase()];
        const chatId = String(c.chatId ?? c.from ?? '');
        if (!status || !c.id || !chatId || c.isGroup === true || isGroupJid(chatId)) continue;
        const at = c.date ? Date.parse(String(c.date)) : NaN;
        out.push({
          type: 'call',
          chatId,
          callId: String(c.id),
          direction: 'in',
          status,
          senderPhone: phoneDigits(String(c.from ?? chatId)),
          isVideo: c.isVideo === true,
          timestamp: Number.isFinite(at) ? new Date(at).toISOString() : undefined,
        });
      }
      return out;
    }
    case 'presence.update':
      return evolutionPresence(d);
    case 'connection.update':
      return [{ type: 'session', status: evolutionStatus(d.state), phone: d.wuid ? phoneDigits(String(d.wuid)) : undefined }];
    case 'qrcode.updated': {
      const qr = ((d.qrcode ?? {}) as Json).base64;
      return [{ type: 'session', status: 'qr', qr: qr ? String(qr) : undefined }];
    }
    case 'group.participants.update':
    case 'group-participants.update': {
      const action = String(d.action ?? '') as ParticipantAction;
      if (!['add', 'remove', 'promote', 'demote'].includes(action) || !d.id) return [];
      // participantsData (Evolution 2.3): los mismos participantes con el teléfono resuelto (participants pueden ser lids).
      const resolved = Array.isArray(d.participantsData) ? (d.participantsData as unknown[]) : [];
      const parts = resolved.length ? resolved : Array.isArray(d.participants) ? (d.participants as unknown[]) : [];
      const phones = parts.map(participantPhone).filter(Boolean);
      const author = groupPerson(d.authorPn, d.author);
      return phones.length ? [{ type: 'participants', chatId: String(d.id), action, phones, ...(author ? { author } : {}) }] : [];
    }
    case 'groups.upsert': {
      // Un grupo nuevo para la cuenta (lo creó ella o la incluyeron al crearlo): la metadata completa.
      const rows = Array.isArray(d) ? (d as Json[]) : [d];
      return rows.flatMap((g): InboundEvent[] => {
        const id = String(g.id ?? '');
        if (!isGroupJid(id)) return [];
        const creation = Number(g.creation);
        const owner = groupPerson(g.ownerPn, g.owner);
        const author = groupPerson(g.authorPn, g.author);
        const parts = Array.isArray(g.participants) ? (g.participants as unknown[]) : [];
        return [
          {
            type: 'group',
            chatId: id,
            event: 'create',
            ...(typeof g.subject === 'string' && g.subject.trim() ? { subject: g.subject.replace(/\s+/g, ' ').trim().slice(0, 200) } : {}),
            ...(owner ? { owner } : {}),
            ...(author ? { author } : {}),
            ...(Number.isFinite(creation) && creation > 0 ? { creation } : {}),
            phones: parts.map(participantPhone).filter(Boolean).slice(0, 2000),
          },
        ];
      });
    }
    case 'groups.update': {
      // Solo los cambios con autor: al conectar llega la metadata completa de todos los grupos (sin autor), que no es un aviso.
      const rows = Array.isArray(d) ? (d as Json[]) : [d];
      return rows.flatMap((g): InboundEvent[] => {
        const id = String(g.id ?? '');
        const author = groupPerson(g.authorPn, g.author);
        if (!isGroupJid(id) || !author || Array.isArray(g.participants)) return [];
        if (typeof g.subject === 'string' && g.subject.trim()) return [{ type: 'group', chatId: id, event: 'subject', subject: g.subject.replace(/\s+/g, ' ').trim().slice(0, 200), author }];
        if (typeof g.desc === 'string') return [{ type: 'group', chatId: id, event: 'description', author }];
        // La foto (parche 0008: el mensaje de sistema GROUP_CHANGE_ICON sale como groups.update con `picture`).
        if (g.picture === 'changed' || g.picture === 'removed') return [{ type: 'group', chatId: id, event: 'icon', author, ...(g.picture === 'removed' ? { removed: true } : {}) }];
        // Ajustes (Baileys los manda en groups.update con quién los cambió): solo admins escriben, solo admins editan,
        // mensajes temporales. Pueden venir juntos.
        const out: InboundEvent[] = [];
        if (typeof g.announce === 'boolean') out.push({ type: 'group', chatId: id, event: 'announce', on: g.announce, author });
        if (typeof g.restrict === 'boolean') out.push({ type: 'group', chatId: id, event: 'locked', on: g.restrict, author });
        const eph = ephemeralOf(g.ephemeralDuration);
        if (eph !== null) out.push({ type: 'group', chatId: id, event: 'ephemeral', seconds: eph, author });
        return out;
      });
    }
    default:
      return [];
  }
}

/**
 * Un archivo recibido por Evolution: getBase64FromMediaMessage con solo la
 * key del mensaje (el gateway lo busca en su base y lo descifra). Nada del
 * mensaje que llegó por el webhook se reenvía. La respuesta se lee con tope
 * (base64 del máximo más un margen) y se vuelve a medir al decodificar.
 */
async function evolutionMedia(
  api: (path: string, method?: string, body?: unknown, o?: { maxBytes?: number; errorReason?: (text: string) => ProviderError['reason'] }) => Promise<unknown>,
  instance: string,
  ref: MediaRef,
  maxBytes: number,
  /** El pedido que puede esperar al teléfono (re-subida): con más tiempo que uno común. */
  slowApi: typeof api = api,
): Promise<FetchedMedia> {
  const key = { id: ref.providerMessageId, remoteJid: ref.chatId, fromMe: ref.fromMe };
  const ask = (message: Json, via: typeof api) =>
    via(`/chat/getBase64FromMediaMessage/${instance}`, 'POST', { message, convertToMp4: false }, { maxBytes: Math.ceil((maxBytes * 4) / 3) + 64 * 1024, errorReason: gatewayReason }) as Promise<Json>;
  let r: Json;
  try {
    r = await ask({ key }, api);
  } catch (err) {
    // "Message not found" (400): el gateway no guardó el mensaje (llegó por la sincronización del historial al
    // volver a vincular, o la instancia es nueva). Con la clave del archivo se baja directo de WhatsApp; si el enlace
    // venció, Baileys le pide al teléfono que lo vuelva a subir (updateMediaMessage), y eso puede tardar.
    const e = err instanceof ProviderError ? err : null;
    const missing = !!e && e.reason !== 'offline' && (e.code === 'not_found' || e.httpStatus === 400);
    if (!missing || !ref.wire) throw err;
    r = await ask({ key, message: wireMessage(ref.wire) }, slowApi);
  }
  const b64 = typeof r.base64 === 'string' ? r.base64.replace(/^data:[^,]*,/, '') : '';
  if (!b64) throw new ProviderError('not_found');
  if (Math.floor((b64.length * 3) / 4) > maxBytes) throw new ProviderError('provider_error', 413);
  const data = Buffer.from(b64, 'base64');
  if (data.length === 0 || data.length > maxBytes) throw new ProviderError('provider_error', 413);
  return { data, mimetype: String(r.mimetype ?? 'application/octet-stream'), filename: String(r.fileName ?? '') };
}

/**
 * Cómo direcciona WhatsApp un grupo y quiénes son (teléfono y lid), para las
 * menciones (lib/wa-mention-jids.ts), a partir de /group/findGroupInfos:
 * Baileys da cada participante con su id ("<lid>@lid" en un grupo por lid) y
 * el otro id al lado (phoneNumber o lid).
 */
export function mentionGroupOf(raw: unknown): MentionGroup | null {
  const parts = Array.isArray((raw as Json | null)?.participants) ? ((raw as Json).participants as unknown[]) : null;
  if (!parts?.length) return null;
  return {
    addressing: groupAddressing(parts.map((p) => (typeof p === 'string' ? p : (p as Json | null)?.id))),
    members: parts.slice(0, 2000).flatMap((p) => {
      const phone = participantPhone(p);
      const lid = participantLid(p);
      return phone || lid ? [{ phone, ...(lid ? { lid } : {}) }] : [];
    }),
  };
}

/** Grupos ya consultados para mencionar (5 minutos): dos menciones seguidas en el mismo grupo no lo piden dos veces. */
const mentionGroups = new Map<string, { at: number; group: MentionGroup }>();
const MENTION_GROUP_TTL = 5 * 60_000;

export function evolutionProvider(cfg: BridgeConfig, opts: { fetch?: FetchLike } = {}): GroupsProvider & { start(): Promise<ConnectState> } {
  const f = opts.fetch ?? defaultBridgeFetch;
  const fMedia = opts.fetch ?? mediaBridgeFetch;
  const instance = encodeURIComponent(cfg.session || 'zerosoft');
  const headers = { apikey: cfg.apiKey ?? '' };
  type ApiOpts = { maxBytes?: number; errorReason?: (text: string) => ProviderError['reason'] };
  const api = (path: string, method = 'GET', body?: unknown, o?: ApiOpts) =>
    bridgeRequest(f, `${baseOf(cfg)}${path}`, headers, method, body, o);
  /** Bajar un archivo que hay que pedirle al teléfono: hasta 45 s. */
  const slowApi = (path: string, method = 'GET', body?: unknown, o?: ApiOpts) =>
    bridgeRequest(opts.fetch ?? slowMediaFetch, `${baseOf(cfg)}${path}`, headers, method, body, o);
  const mediaApi = (path: string, body: unknown) => bridgeRequest(fMedia, `${baseOf(cfg)}${path}`, headers, 'POST', body);
  const q = (groupId: string) => `?groupJid=${encodeURIComponent(groupId)}`;

  /** El grupo para mencionar (cacheado); null si el servidor no lo da: se menciona por teléfono. */
  async function mentionGroup(chatId: string): Promise<MentionGroup | null> {
    const key = `${baseOf(cfg)}|${instance}|${chatId}`;
    const hit = mentionGroups.get(key);
    if (hit && Date.now() - hit.at < MENTION_GROUP_TTL) return hit.group;
    const group = mentionGroupOf(await api(`/group/findGroupInfos/${instance}${q(chatId)}`).catch(() => null));
    if (mentionGroups.size > 500) mentionGroups.clear();
    // Si el servidor no respondió, no se recuerda: el próximo envío vuelve a preguntar.
    if (group) mentionGroups.set(key, { at: Date.now(), group });
    return group;
  }

  async function qr(): Promise<string | undefined> {
    const r = (await api(`/instance/connect/${instance}`).catch(() => null)) as Json | null;
    const b64 = r?.base64 ? String(r.base64) : '';
    return b64 ? (b64.startsWith('data:') ? b64 : `data:image/png;base64,${b64}`) : undefined;
  }

  async function state(): Promise<ConnectState> {
    const r = (await api(`/instance/connectionState/${instance}`)) as Json;
    const status = evolutionStatus(((r.instance ?? r) as Json).state);
    const out: ConnectState = { status };
    if (status === 'qr') out.qr = await qr();
    if (status === 'connected') {
      const list = (await api(`/instance/fetchInstances?instanceName=${instance}`).catch(() => [])) as Json[];
      const row = Array.isArray(list) ? list[0] : undefined;
      const owner = row?.ownerJid ?? ((row?.instance ?? {}) as Json).owner;
      if (owner) out.phone = phoneDigits(String(owner));
    }
    return out;
  }

  /**
   * Estado al conectar. Una sesión cerrada (se desvinculó desde el teléfono, o venció el QR) no
   * vuelve a pedir QR sola: hay que arrancarla con /instance/connect, que además lo devuelve.
   */
  async function start(): Promise<ConnectState> {
    const s = await state();
    if (s.status !== 'disconnected') return s;
    const code = await qr();
    return code ? { status: 'qr', qr: code } : state();
  }

  const history: HistorySource = {
    async chats(page, size) {
      const rows = (await api(`/chat/findChats/${instance}`, 'POST', { take: size, skip: page * size }, { maxBytes: 8 * 1024 * 1024 })) as unknown;
      return (Array.isArray(rows) ? (rows as Json[]) : []).flatMap((c): HistoryChat[] => {
        const remoteJid = String(c.remoteJid ?? '');
        if (!remoteJid || /@(broadcast|newsletter)$/.test(remoteJid)) return [];
        const last = (c.lastMessage ?? {}) as Json;
        const lk = (last.key ?? {}) as Json;
        // El teléfono del chat: el del último mensaje (remoteJidAlt o senderPn) o el que traiga el chat mismo.
        const chatId = pnJid(remoteJid, lk.remoteJidAlt, lk.senderPn, last.senderPn, c.remoteJidAlt, c.senderPn);
        const isGroup = isGroupJid(chatId);
        // En un 1:1, el nombre del contacto; si no hay, el pushName del último mensaje que mandó la otra persona.
        const name = cleanPushName(c.pushName) || (!isGroup && lk.fromMe !== true ? cleanPushName(last.pushName) : '');
        const ts = Number(last.messageTimestamp);
        const pic = typeof c.profilePicUrl === 'string' && /^https:\/\//.test(c.profilePicUrl) ? c.profilePicUrl : '';
        // El último mensaje, para la vista previa del chat aunque el servidor no guarde su historial.
        const lastMsg = lk.id ? evolutionMessageEvents(last, true).find((e): e is Extract<InboundEvent, { type: 'message' }> => e.type === 'message') : undefined;
        return [
          {
            remoteJid,
            chatId,
            isGroup,
            name,
            pictureUrl: pic,
            unread: Math.max(0, Number(c.unreadCount) || 0),
            archived: c.archived === true || c.archive === true,
            lastAt: Number.isFinite(ts) ? ts : 0,
            ...(lastMsg ? { last: lastMsg } : {}),
          },
        ];
      });
    },
    async messagePage(remoteJid, size, page) {
      const r = (await api(
        `/chat/findMessages/${instance}`,
        'POST',
        { where: { key: { remoteJid } }, offset: Math.max(1, Math.min(size, 500)), page: Math.max(1, Math.floor(page)) },
        { maxBytes: 16 * 1024 * 1024 },
      )) as Json;
      const box = (r.messages ?? {}) as Json;
      const list = Array.isArray(box.records) ? (box.records as Json[]) : [];
      const pages = Number(box.pages);
      const current = Number(box.currentPage) || Math.floor(page);
      const events = list
        .slice()
        .sort((a, b) => Number(a.messageTimestamp ?? 0) - Number(b.messageTimestamp ?? 0))
        .flatMap((m) => evolutionMessageEvents(m, true));
      // Sin "pages" (otra versión), hay más mientras la página venga llena.
      const more = Number.isFinite(pages) && pages > 0 ? current < pages : list.length >= size;
      return { events, more, total: Number(box.total) || 0 };
    },
    async messages(remoteJid, limit, page = 1) {
      const r = (await api(
        `/chat/findMessages/${instance}`,
        'POST',
        { where: { key: { remoteJid } }, offset: Math.max(1, Math.min(limit, 500)), page: Math.max(1, Math.floor(page)) },
        { maxBytes: 16 * 1024 * 1024 },
      )) as Json;
      const records = ((r.messages ?? {}) as Json).records;
      const list = Array.isArray(records) ? (records as Json[]) : [];
      // Vienen del más nuevo al más viejo: se devuelven en orden (las respuestas encuentran su cita).
      return list
        .slice()
        .sort((a, b) => Number(a.messageTimestamp ?? 0) - Number(b.messageTimestamp ?? 0))
        .flatMap((m) => evolutionMessageEvents(m, true));
    },
    async contacts(page, size) {
      const rows = (await api(`/chat/findContacts/${instance}`, 'POST', { offset: size, page: page + 1 }, { maxBytes: 8 * 1024 * 1024 })) as unknown;
      return evolutionContactEvents(Array.isArray(rows) ? (rows as Json[]) : []).flatMap((e): HistoryContact[] =>
        e.type === 'contact'
          ? [{ chatId: e.chatId, name: e.name ?? '', pictureUrl: e.pictureUrl ?? '', ...(e.saved ? { saved: e.saved } : {}), ...(e.lid ? { lid: e.lid } : {}), ...(e.phone ? { phone: e.phone } : {}) }]
          : [],
      );
    },
    async picture(chatId) {
      const r = (await api(`/chat/fetchProfilePictureUrl/${instance}`, 'POST', { number: chatId }).catch(() => null)) as Json | null;
      const url = r ? String(r.profilePictureUrl ?? '') : '';
      return /^https?:\/\//.test(url) ? url : '';
    },
  };

  async function update(groupId: string, action: ParticipantAction, phones: string[]): Promise<ParticipantResult[]> {
    const r = (await api(`/group/updateParticipant/${instance}${q(groupId)}`, 'POST', {
      action,
      participants: phones.map(phoneDigits),
    })) as Json;
    // Evolution devuelve el resultado por participante cuando WhatsApp lo rechaza (privacidad, no existe).
    const rows = Array.isArray(r.updateParticipants) ? (r.updateParticipants as Json[]) : [];
    return phones.map((phone) => {
      const hit = rows.find((x) => phoneDigits(idString(x.jid ?? x.id)) === phoneDigits(phone));
      const status = String(hit?.status ?? '200');
      return status === '200' ? { phone, ok: true } : { phone, ok: false, error: `whatsapp_${status}` };
    });
  }

  return {
    kind: 'evolution',
    caps: PROVIDER_CAPS.evolution,
    /** /instance/connect con el número devuelve, además del QR, el código para vincular desde el teléfono. */
    async pairingCode(phone) {
      const r = (await api(`/instance/connect/${instance}?number=${phoneDigits(phone)}`)) as Json;
      const code = String(r.pairingCode ?? '').trim();
      if (!code) throw new ProviderError('provider_error');
      return code;
    },
    history,
    async connect(webhookUrl, headers) {
      const webhook = evolutionWebhook(webhookUrl, headers);
      try {
        await api('/instance/create', 'POST', {
          instanceName: cfg.session || 'zerosoft',
          qrcode: true,
          integration: 'WHATSAPP-BAILEYS',
          // WhatsApp manda el historial solo al vincular y solo si la instancia lo pide.
          syncFullHistory: true,
          webhook,
        });
      } catch (err) {
        if (!(err instanceof ProviderError) || ![400, 403, 409].includes(err.httpStatus ?? 0)) throw err;
        await api(`/webhook/set/${instance}`, 'POST', { webhook });
      }
      return start();
    },
    async setWebhook(webhookUrl, headers) {
      await api(`/webhook/set/${instance}`, 'POST', { webhook: evolutionWebhook(webhookUrl, headers) });
    },
    syncWebhookEvents: () => syncEvolutionWebhook((path, method, body) => api(path, method, body), instance),
    state,
    start,
    /**
     * Grupo: /group/findGroupInfos (rápido, uno por vez; fetchAllGroups tarda
     * minutos con muchos grupos). Persona: /chat/fetchProfile (nombre, "info" y foto).
     */
    async chatInfo(chatId): Promise<ChatInfo | null> {
      const https = (v: unknown) => (typeof v === 'string' && /^https:\/\//.test(v) ? v.slice(0, 2000) : '');
      if (isGroupJid(chatId)) {
        const r = (await api(`/group/findGroupInfos/${instance}${q(chatId)}`)) as Json;
        if (!r || typeof r !== 'object' || !r.id) return null;
        const parts = Array.isArray(r.participants) ? (r.participants as Json[]) : [];
        const size = Number(r.size);
        const creation = Number(r.creation);
        return {
          name: typeof r.subject === 'string' ? r.subject.replace(/\s+/g, ' ').trim().slice(0, 200) : '',
          about: typeof r.desc === 'string' ? r.desc.slice(0, 2000) : '',
          pictureUrl: https(r.pictureUrl),
          participants: parts
            .slice(0, 2000)
            .map((p) => {
              const lid = participantLid(p);
              const name = cleanPushName(p.name ?? p.notify ?? p.pushName);
              return { phone: participantPhone(p), role: roleOf(p.admin), ...(lid ? { lid } : {}), ...(name ? { name } : {}) };
            })
            .filter((p) => p.phone),
          // Los que solo traen lid: no se listan como teléfono, pero nombran las menciones "@<lid>".
          lidParticipants: parts
            .slice(0, 2000)
            .filter((p) => !participantPhone(p))
            .flatMap((p) => {
              const lid = participantLid(p);
              const name = cleanPushName(p.name ?? p.notify ?? p.pushName);
              return lid ? [{ lid, ...(name ? { name } : {}) }] : [];
            }),
          size: Number.isFinite(size) && size > 0 ? size : parts.length,
          ...(Number.isFinite(creation) && creation > 0 ? { createdAt: creation } : {}),
          ...(groupPerson(r.ownerPn, r.owner) ? { owner: groupPerson(r.ownerPn, r.owner) } : {}),
          // Ajustes del grupo (metadata de Baileys): solo admins escriben, solo admins editan, mensajes temporales.
          ...flagsOf(r),
          ...(ephemeralOf(r.ephemeralDuration) !== null ? { ephemeral: ephemeralOf(r.ephemeralDuration)! } : {}),
        };
      }
      const r = (await api(`/chat/fetchProfile/${instance}`, 'POST', { number: chatId })) as Json;
      if (!r || typeof r !== 'object') return null;
      const st = r.status;
      const about = typeof st === 'string' ? st : st && typeof st === 'object' ? String((st as Json).status ?? '') : '';
      // El perfil solo trae nombre en cuentas de empresa: si no, el que el contacto puso en WhatsApp (findContacts).
      let name = cleanPushName(r.name);
      if (!name) {
        const rows = (await api(`/chat/findContacts/${instance}`, 'POST', { where: { remoteJid: chatId } }).catch(() => [])) as unknown;
        const first = Array.isArray(rows) ? ((rows as Json[]).find((c) => c.remoteJid === chatId) ?? null) : null;
        name = cleanPushName(first?.pushName);
      }
      // La foto: la del perfil; si no viene (pasa seguido, sobre todo con chats por lid), se pide aparte.
      let pictureUrl = https(r.picture);
      if (!pictureUrl) {
        const pic = (await api(`/chat/fetchProfilePictureUrl/${instance}`, 'POST', { number: chatId }).catch(() => null)) as Json | null;
        pictureUrl = https(pic?.profilePictureUrl);
      }
      return { name, about: about.trim().slice(0, 1000), pictureUrl, isBusiness: r.isBusiness === true };
    },
    async profilePicture(chatId) {
      try {
        const r = (await api(`/chat/fetchProfilePictureUrl/${instance}`, 'POST', { number: chatId })) as Json;
        const url = r && typeof r === 'object' ? String(r.profilePictureUrl ?? '') : '';
        return /^https:\/\//.test(url) ? url.slice(0, 2000) : '';
      } catch (err) {
        // Sin foto o número que no existe: Evolution responde 400/404. Lo demás (429, caído) se informa.
        if (err instanceof ProviderError && (err.code === 'not_found' || err.httpStatus === 400)) return '';
        throw err;
      }
    },
    async disconnect() {
      await api(`/instance/logout/${instance}`, 'DELETE').catch(() => null);
    },
    /** Cierra el socket y reconecta con la misma sesión (no pide QR). Evolution responde 200 con `error` si falla. */
    async restart() {
      const r = (await api(`/instance/restart/${instance}`, 'POST')) as Json;
      if (r && r.error === true) throw new ProviderError('provider_error');
    },
    async recentMessages(fromSec, toSec, limit) {
      const iso = (s: number) => new Date(Math.floor(s) * 1000).toISOString();
      const r = (await api(
        `/chat/findMessages/${instance}`,
        'POST',
        { where: { messageTimestamp: { gte: iso(fromSec), lte: iso(toSec) } }, offset: Math.max(1, Math.min(Math.floor(limit), 500)), page: 1 },
        { maxBytes: 16 * 1024 * 1024 },
      )) as Json;
      const records = ((r.messages ?? {}) as Json).records;
      const list = Array.isArray(records) ? (records as Json[]) : [];
      return list
        .slice()
        .sort((a, b) => Number(a.messageTimestamp ?? 0) - Number(b.messageTimestamp ?? 0))
        .flatMap((m) => evolutionMessageEvents(m, false));
    },
    /**
     * /chat/sendPresence: Evolution se suscribe a la presencia del chat (llegan
     * "escribiendo" y "en línea" por PRESENCE_UPDATE), manda la nuestra y la
     * deja en pausa después de `ms` (el pedido tarda eso).
     */
    async sendPresence(chatId, state, ms) {
      await api(`/chat/sendPresence/${instance}`, 'POST', { number: chatId, presence: state, delay: Math.max(0, Math.min(ms, 10_000)) });
    },
    /** /chat/whatsappNumbers (Evolution v2): si el teléfono tiene WhatsApp y con qué id. No manda nada al contacto. */
    async checkNumber(phone) {
      const rows = (await api(`/chat/whatsappNumbers/${instance}`, 'POST', { numbers: [phoneDigits(phone)] })) as unknown;
      const first = Array.isArray(rows) ? ((rows[0] ?? null) as Json | null) : null;
      if (!first || typeof first.exists !== 'boolean') return null;
      const jid = typeof first.jid === 'string' && /^\d{8,15}@s\.whatsapp\.net$/.test(first.jid) ? first.jid : undefined;
      return { exists: first.exists, ...(jid ? { jid } : {}) };
    },
    /** /chat/updateBlockStatus (Evolution v2): bloquea o desbloquea el número en WhatsApp. */
    async blockContact(chatId, block) {
      await api(`/chat/updateBlockStatus/${instance}`, 'POST', { number: chatId, status: block ? 'block' : 'unblock' });
    },
    /**
     * /chat/fetchHistory (parche 0002 de infra/evolution): el teléfono manda el
     * historial del chat y llega por el webhook (MESSAGES_SET). Sin el parche
     * Evolution responde 404 y sale como 'not_found'.
     */
    async fetchHistory(chatId, o) {
      const count = Math.max(1, Math.min(100, Math.floor(o.count) || 50));
      const after = o.after && Number.isFinite(o.after) && o.after > 0 ? Math.floor(o.after) : undefined;
      // `anchor` (parche 0006): el mensaje desde el que se piden los anteriores, aunque el gateway no lo tenga
      // guardado. Un gateway sin el parche lo ignora y ancla en uno suyo (el primero posterior a `after`).
      const a = o.anchor && o.anchor.id && o.anchor.timestamp > 0 ? o.anchor : undefined;
      const anchor = a ? { id: a.id, fromMe: a.fromMe, timestamp: Math.floor(a.timestamp), ...(a.participant ? { participant: a.participant } : {}) } : undefined;
      const r = (await api(`/chat/fetchHistory/${instance}`, 'POST', { remoteJid: chatId, count, ...(after ? { after } : {}), ...(anchor ? { anchor } : {}) })) as Json | null;
      const requestId = r && typeof r.requestId === 'string' ? r.requestId : undefined;
      const used = r && typeof r.anchor === 'object' && r.anchor ? String((r.anchor as Json).id ?? '') : '';
      return { ...(requestId ? { requestId } : {}), ...(used ? { anchorId: used } : {}) };
    },
    /** /chat/archiveChat (Evolution v2): el cuerpo lo arma evolutionArchiveBody. */
    async archiveChat(chatId, archive, last, altId, activity, opts) {
      // Un 1:1 puede estar repartido en Evolution entre sus dos ids (lid y teléfono): lo que llega y lo que se manda
      // desde el teléfono queda con el id del chat, y lo que mandamos nosotros por número, con el teléfono. Evolution
      // busca "el último mensaje" solo bajo el id pedido: si el más nuevo está bajo el otro, la orden sale con una
      // referencia vieja y el teléfono la descarta sin avisar (ve mensajes posteriores). Entonces va el más nuevo de
      // los dos, con el id del chat.
      const newest = async (jid: string): Promise<{ id: string; fromMe: boolean; ts: number } | null> => {
        const r = (await api(`/chat/findMessages/${instance}`, 'POST', { where: { key: { remoteJid: jid } }, offset: 1, page: 1 })) as Json;
        const records = ((r.messages ?? {}) as Json).records;
        const m = Array.isArray(records) ? (records[0] as Json | undefined) : undefined;
        const key = (m?.key ?? {}) as Json;
        const raw = Number(m?.messageTimestamp);
        const ts = Number.isFinite(raw) && raw > 0 ? Math.floor(raw > 1e12 ? raw / 1000 : raw) : 0;
        return typeof key.id === 'string' && key.id && ts ? { id: key.id, fromMe: key.fromMe === true, ts } : null;
      };
      let other: ArchiveRef | undefined;
      if (altId && altId !== chatId && !isGroupJid(chatId)) {
        const [own, alt] = await Promise.all([newest(chatId).catch(() => null), newest(altId).catch(() => null)]);
        if (alt && (!own || alt.ts > own.ts)) other = { id: alt.id, fromMe: alt.fromMe, timestamp: alt.ts };
      }
      // Primero con el último mensaje que Evolution tiene guardado: lleva la clave exacta que conoce WhatsApp (en los
      // grupos, quien escribió va como "<lid>@lid"). Con la nuestra (el teléfono) Evolution respondía bien pero el
      // teléfono no encontraba el mensaje y descartaba el archivado sin avisar. Si Evolution no tiene mensajes de ese
      // chat, se manda la referencia nuestra, como antes.
      // 409: nuestro Evolution (parche 0004) no manda nada si la línea no puede sincronizar el archivado
      // (`app_state_unavailable`): reintentar con otra referencia no sirve, hay que volver a vincular.
      const appState = (err: unknown) =>
        err instanceof ProviderError && err.httpStatus === 409 ? new ProviderError('app_state_unavailable', 409) : err;
      // Un envío que el teléfono no tomó (lib/wa-archive-sync.ts, verifyArchivePushes): el rango va solo con la hora, sin
      // la clave de un mensaje (parche 0029). La hora es la del mensaje más nuevo que conocemos, o la última actividad.
      if (opts?.forceRange) {
        const ts = Math.max(last?.timestamp ?? 0, other?.timestamp ?? 0, Number.isFinite(activity) ? Math.floor(activity as number) : 0);
        if (ts > 0) {
          await api(`/chat/archiveChat/${instance}`, 'POST', { chat: chatId, archive, lastActivity: ts, forceRange: true }).catch((err) => {
            throw appState(err);
          });
          return;
        }
      }
      try {
        // Sin mensaje propio que mandar, va la última actividad del chat: si Evolution tampoco tiene uno, con el parche 0027
        // archiva con un rango sin mensajes (sin el parche, el campo se ignora).
        const lastActivity = !last && Number.isFinite(activity) && (activity as number) > 0 ? Math.floor(activity as number) : 0;
        await api(
          `/chat/archiveChat/${instance}`,
          'POST',
          other ? evolutionArchiveBody(chatId, archive, other) : { chat: chatId, archive, ...(lastActivity ? { lastActivity } : {}) },
        );
      } catch (err) {
        const e = appState(err);
        if (!last || e !== err) throw e;
        await api(`/chat/archiveChat/${instance}`, 'POST', evolutionArchiveBody(chatId, archive, last)).catch((err2) => {
          throw appState(err2);
        });
      }
    },
    /**
     * /chat/appState (parche 0010): si la línea tiene su clave de app-state y qué versión de `regular_low` leyó. Solo
     * lectura, no toca WhatsApp. Un Evolution sin el parche responde 404: null (no se sabe).
     */
    async archiveHealth() {
      let r: Json;
      try {
        r = (await api(`/chat/appState/${instance}`, 'POST', {})) as Json;
      } catch (err) {
        if (err instanceof ProviderError && (err.httpStatus === 404 || err.httpStatus === 400)) return null;
        throw err;
      }
      return evolutionArchiveHealth(r);
    },
    async sendText(chatId, text, o) {
      // Menciones: el texto y la lista con el mismo id por persona (lid en un grupo por lid, si no el teléfono con su
      // JID completo), igual en lo mandado en el momento y en lo programado (lib/wa-mention-jids.ts).
      const m = o?.mentions?.length ? waMentionPayload(text, o.mentions, isGroupJid(chatId) ? await mentionGroup(chatId) : null) : null;
      const r = (await api(`/message/sendText/${instance}`, 'POST', {
        number: chatId,
        text: m ? m.text : text,
        ...(o?.replyTo ? { quoted: { key: { id: o.replyTo } } } : {}),
        ...(m?.mentioned.length ? { mentioned: m.mentioned } : {}),
        // "@all": Evolution menciona a cada participante del grupo (mentionsEveryOne; lib/wa-mention-all.ts).
        ...(o?.mentionAll && isGroupJid(chatId) ? { mentionsEveryOne: true } : {}),
        // Con vista previa salvo que la persona la haya sacado en el composer (la arma el servidor de WhatsApp).
        linkPreview: o?.linkPreview !== false,
        // Reenvío: la marca "Reenviado" de WhatsApp (parche 0013 del gateway; sin él, el campo se ignora).
        ...evolutionForward(o?.forward),
      })) as Json;
      return { id: String(((r.key ?? {}) as Json).id ?? '') };
    },
    /**
     * Media según el tipo (lib/groups-media.ts), contra Evolution v2.3:
     * - nota de voz: /message/sendWhatsAppAudio con encoding (Evolution la
     *   convierte a OGG/Opus con ffmpeg: sirve el webm del navegador);
     * - sticker: /message/sendSticker; un WebP en base64 sale tal cual, sin la
     *   conversión de Evolution que lo dejaba quieto (evolutionStickerBody);
     * - imagen, video, audio y documento: /message/sendMedia. Evolution saca el
     *   mimetype del nombre del archivo, así que el nombre lleva la extensión.
     * El archivo va como URL pública o, si no hay, en base64.
     */
    async sendMedia(chatId, media) {
      const kind = media.kind ?? planOutboundKind(media.mimetype, undefined, null);
      const source = media.base64 ?? media.url;
      // `forward` (reenvío) va en los cuatro: la marca "Reenviado" de WhatsApp (lib/wa-forward.ts).
      const extra = { ...(media.replyTo ? { quoted: { key: { id: media.replyTo } } } : {}), ...evolutionForward(media.forward) };
      let r: Json;
      if (kind === 'voice') {
        r = (await mediaApi(`/message/sendWhatsAppAudio/${instance}`, { number: chatId, audio: source, encoding: true, ...extra })) as Json;
      } else if (kind === 'sticker') {
        r = (await mediaApi(`/message/sendSticker/${instance}`, { ...evolutionStickerBody(chatId, source, media.mimetype), ...extra })) as Json;
      } else {
        const fileName = evolutionFileName(media.filename, media.mimetype, kind);
        // Menciones en el pie: igual que en sendText (el pie y `mentioned` con el mismo id por persona).
        const caption = media.caption ?? '';
        const m = kind !== 'audio' && caption && media.mentions?.length ? waMentionPayload(caption, media.mentions, isGroupJid(chatId) ? await mentionGroup(chatId) : null) : null;
        r = (await mediaApi(`/message/sendMedia/${instance}`, {
          number: chatId,
          mediatype: kind,
          mimetype: kind === 'image' ? 'image/jpeg' : kind === 'video' ? 'video/mp4' : media.mimetype.split(';')[0].trim(),
          media: source,
          fileName,
          // WhatsApp no muestra texto en un audio: lo manda aparte quien llama.
          ...(kind === 'audio' ? {} : { caption: m ? m.text : caption }),
          ...(m?.mentioned.length ? { mentioned: m.mentioned } : {}),
          ...(kind !== 'audio' && caption && media.mentionAll && isGroupJid(chatId) ? { mentionsEveryOne: true } : {}),
          // Un GIF (lib/wa-gifs.ts). Nuestro Evolution lo lee con el parche 0018 (infra/evolution); uno sin el
          // parche ignora el campo y fija gifPlayback en false, así que llega como un video común.
          ...(kind === 'video' && media.gifPlayback ? { gifPlayback: true } : {}),
          ...extra,
        })) as Json;
      }
      const id = String(((r.key ?? {}) as Json).id ?? '');
      if (!id) throw new ProviderError('provider_error');
      return { id };
    },
    async react(chatId, messageId, emoji, fromMe) {
      await api(`/message/sendReaction/${instance}`, 'POST', { key: { remoteJid: chatId, fromMe, id: messageId }, reaction: emoji });
    },
    async sendPoll(chatId, poll) {
      const r = (await api(`/message/sendPoll/${instance}`, 'POST', {
        number: chatId,
        name: poll.question,
        selectableCount: poll.multi ? poll.options.length : 1,
        values: poll.options,
      })) as Json;
      return { id: String(((r.key ?? {}) as Json).id ?? '') };
    },
    /**
     * /message/sendEvent (parche 0015 de infra/evolution): Baileys arma el eventMessage. Un Evolution sin el parche
     * responde 404: 'unsupported', y la app avisa que hace falta el servidor actualizado.
     */
    async sendEvent(chatId, ev) {
      const seconds = (iso: string) => Math.floor(Date.parse(iso) / 1000);
      let r: Json;
      try {
        r = (await api(`/message/sendEvent/${instance}`, 'POST', {
          number: chatId,
          name: ev.name,
          ...(ev.description ? { description: ev.description } : {}),
          startTime: seconds(ev.start),
          ...(ev.end ? { endTime: seconds(ev.end) } : {}),
          ...(ev.location?.name ? { location: { name: ev.location.name } } : {}),
        })) as Json;
      } catch (err) {
        if (err instanceof ProviderError && err.httpStatus === 404) throw new ProviderError('unsupported', 404);
        throw err;
      }
      const id = String(((r.key ?? {}) as Json).id ?? '');
      if (!id) throw new ProviderError('provider_error');
      return { id };
    },
    /**
     * /message/sendPollVote (parche 0017 de infra/evolution): el gateway cifra el voto con el secreto de la encuesta
     * que tiene guardado y lo manda como el teléfono. Sin el parche responde 404: 'unsupported', y la app vuelve a la
     * nota de votar desde el teléfono. Una encuesta que el gateway no tiene (o sin su secreto) responde 400.
     */
    async sendPollVote(chatId, pollMessageId, options) {
      try {
        await api(`/message/sendPollVote/${instance}`, 'POST', { number: chatId, pollMessageId, options });
      } catch (err) {
        if (err instanceof ProviderError && err.httpStatus === 404) throw new ProviderError('unsupported', 404);
        throw err;
      }
      // El gateway lo manda con relayMessage: no vuelve como eco por el webhook.
      return { confirmed: true as const };
    },
    /**
     * /message/sendEventResponse (parche 0020 de infra/evolution): el gateway cifra la respuesta con el secreto del
     * evento que tiene guardado y la manda como el teléfono. Sin el parche responde 404: 'unsupported', y la app deja la
     * nota de responder desde el teléfono. Un evento que el gateway no tiene (llegó antes de vincular la línea, o sin
     * su secreto) responde 400: 'not_found'.
     */
    async sendEventResponse(chatId, eventMessageId, response) {
      try {
        await api(`/message/sendEventResponse/${instance}`, 'POST', { number: chatId, eventMessageId, response: evolutionEventResponse(response) });
      } catch (err) {
        if (err instanceof ProviderError && err.httpStatus === 404) throw new ProviderError('unsupported', 404);
        if (err instanceof ProviderError && err.httpStatus === 400) throw new ProviderError('not_found', 400);
        throw err;
      }
      // Como el voto: sale con relayMessage y no vuelve como eco por el webhook.
      return { confirmed: true as const };
    },
    /**
     * /message/sendEventEdit (parche 0022 de infra/evolution): el gateway cifra el evento nuevo con el secreto del
     * evento y lo manda como el teléfono. Sin el parche responde 404: 'unsupported'. Un evento que el gateway no tiene,
     * que no es de la línea o que ya se canceló responde 400: 'not_found'.
     */
    async editEvent(chatId, eventMessageId, ev) {
      const seconds = (iso: string) => Math.floor(Date.parse(iso) / 1000);
      const body = ev.canceled
        ? { number: chatId, eventMessageId, isCanceled: true }
        : {
            number: chatId,
            eventMessageId,
            name: ev.name,
            ...(ev.description ? { description: ev.description } : {}),
            startTime: seconds(ev.start),
            ...(ev.end ? { endTime: seconds(ev.end) } : {}),
            ...(ev.location?.name ? { location: { name: ev.location.name } } : {}),
          };
      try {
        await api(`/message/sendEventEdit/${instance}`, 'POST', body);
      } catch (err) {
        if (err instanceof ProviderError && err.httpStatus === 404) throw new ProviderError('unsupported', 404);
        if (err instanceof ProviderError && err.httpStatus === 400) throw new ProviderError('not_found', 400);
        throw err;
      }
    },
    /** /message/sendContact: una vCard por contacto (Evolution arma el waid con los dígitos). */
    async sendContact(chatId, contacts) {
      const r = (await api(`/message/sendContact/${instance}`, 'POST', {
        number: chatId,
        contact: contacts.slice(0, 10).map((c) => {
          const digits = phoneDigits(c.phone);
          return { fullName: c.name.slice(0, 100) || `+${digits}`, wuid: digits, phoneNumber: `+${digits}` };
        }),
      })) as Json;
      const id = String(((r.key ?? {}) as Json).id ?? '');
      if (!id) throw new ProviderError('provider_error');
      return { id };
    },
    /**
     * /chat/markMessageAsRead → Baileys readMessages, que con las confirmaciones de lectura apagadas
     * manda 'read-self' en lugar de 'read' (el contacto no ve tildes azules). No mandar recibos a mano.
     */
    async markRead(chatId, messageIds) {
      if (!messageIds.length) return;
      await api(`/chat/markMessageAsRead/${instance}`, 'POST', {
        readMessages: messageIds.slice(0, 50).map((id) => ({ remoteJid: chatId, fromMe: false, id })),
      });
    },
    sendTemplate: async () => {
      throw new ProviderError('unsupported');
    },
    listTemplates: async () => [],
    /** /chat/fetchPrivacySettings: { readreceipts: 'all' | 'none', profile, status, online, last, groupadd }. */
    async privacySettings() {
      return parseEvolutionPrivacy(await api(`/chat/fetchPrivacySettings/${instance}`));
    },
    async fullPrivacy() {
      return parseEvolutionFullPrivacy(await api(`/chat/fetchPrivacySettings/${instance}`));
    },
    /** /chat/updatePrivacySettings: Evolution valida los seis campos y los cambia uno por uno en WhatsApp. */
    async updatePrivacy(settings) {
      await api(`/chat/updatePrivacySettings/${instance}`, 'POST', { ...settings });
    },
    /** Ajustes › Perfil: el nombre y la foto los tiene la instancia; la info, el perfil del número propio. */
    async ownProfile(phone) {
      const list = (await api(`/instance/fetchInstances?instanceName=${instance}`)) as unknown;
      const row = Array.isArray(list) ? list[0] : undefined;
      const digits = phoneDigits(phone);
      const profile = digits ? await api(`/chat/fetchProfile/${instance}`, 'POST', { number: digits }).catch(() => null) : null;
      return parseEvolutionOwnProfile(row, profile);
    },
    async updateOwnProfile(patch) {
      if (patch.name !== undefined) await api(`/chat/updateProfileName/${instance}`, 'POST', { name: patch.name });
      if (patch.about !== undefined) await api(`/chat/updateProfileStatus/${instance}`, 'POST', { status: patch.about });
      // Evolution acepta la foto en base64 (o una URL) y la recorta como WhatsApp.
      if (patch.picture === null) await api(`/chat/removeProfilePicture/${instance}`, 'DELETE');
      else if (patch.picture) await api(`/chat/updateProfilePicture/${instance}`, 'POST', { picture: patch.picture.data });
    },
    /**
     * /chat/messageReceipts (parche 0014 de infra/evolution): las confirmaciones
     * por persona que el gateway guardó de un mensaje propio en un grupo, a
     * pedido (Evolution no las manda por el webhook). Sin el parche, o con el
     * parche apagado, responde 404: null.
     */
    async messageReceipts(chatId, providerMessageId) {
      try {
        return parseEvolutionReceipts(await api(`/chat/messageReceipts/${instance}`, 'POST', { id: providerMessageId, remoteJid: chatId }));
      } catch (err) {
        if (err instanceof ProviderError && err.code === 'not_found') return null;
        throw err;
      }
    },
    fetchMedia: (ref, maxBytes) => evolutionMedia(api, instance, ref, maxBytes, slowApi),
    // Un estado de texto para todos los contactos (Evolution arma la lista desde su base de contactos).
    async postTextStatus(text, bg) {
      const r = (await api(`/message/sendStatus/${instance}`, 'POST', { type: 'text', content: text, backgroundColor: bg, font: 1, allContacts: true })) as Json;
      return { providerMessageId: String(((r.key ?? {}) as Json).id ?? '') };
    },
    async listGroups(): Promise<GroupInfo[]> {
      const rows = (await api(`/group/fetchAllGroups/${instance}?getParticipants=false`)) as Json[];
      return (Array.isArray(rows) ? rows : [])
        .map((g) => ({ id: String(g.id ?? ''), name: String(g.subject ?? ''), description: String(g.desc ?? ''), ...flagsOf(g) }))
        .filter((g) => isGroupJid(g.id));
    },
    async createGroup(name, phones) {
      const r = (await api(`/group/create/${instance}`, 'POST', { subject: name, participants: phones.map(phoneDigits) })) as Json;
      const id = String(r.id ?? ((r.groupMetadata ?? {}) as Json).id ?? '');
      if (!id) throw new ProviderError('provider_error');
      return { id, name };
    },
    async participants(groupId) {
      const r = (await api(`/group/participants/${instance}${q(groupId)}`)) as Json;
      const rows = Array.isArray(r.participants) ? (r.participants as Json[]) : [];
      // Los que solo tienen un lid (sin teléfono a la vista) no se pueden listar como teléfono.
      return rows
        .map((p) => {
          const lid = participantLid(p);
          return { phone: participantPhone(p), role: roleOf(p.admin), name: typeof p.name === 'string' ? p.name : undefined, ...(lid ? { lid } : {}) };
        })
        .filter((p) => p.phone);
    },
    updateParticipants: update,
    async inviteLink(groupId, revoke) {
      if (revoke) await api(`/group/revokeInviteCode/${instance}${q(groupId)}`, 'POST');
      const r = (await api(`/group/inviteCode/${instance}${q(groupId)}`)) as Json;
      const url = String(r.inviteUrl ?? (r.inviteCode ? `https://chat.whatsapp.com/${String(r.inviteCode)}` : ''));
      if (!url) throw new ProviderError('provider_error');
      return url;
    },
    async updateGroup(groupId, patch) {
      if (patch.name !== undefined) await api(`/group/updateGroupSubject/${instance}${q(groupId)}`, 'POST', { subject: patch.name });
      if (patch.description !== undefined)
        await api(`/group/updateGroupDescription/${instance}${q(groupId)}`, 'POST', { description: patch.description });
    },
    async editMessage(chatId, messageId, text) {
      await api(`/chat/updateMessage/${instance}`, 'POST', { number: chatId, key: { remoteJid: chatId, fromMe: true, id: messageId }, text });
    },
    async deleteMessage(chatId, messageId) {
      await api(`/chat/deleteMessageForEveryone/${instance}`, 'DELETE', { id: messageId, remoteJid: chatId, fromMe: true });
    },
    /**
     * /message/sendPin (parche 0016 de infra/evolution): el pin sale al chat de WhatsApp como desde el teléfono. Un
     * Evolution sin el parche responde 404: 'unsupported', y el mensaje queda fijado solo en zerosoft.
     */
    async pinMessage(chatId, messageId, pin, key) {
      try {
        await api(`/message/sendPin/${instance}`, 'POST', evolutionPinBody(chatId, messageId, pin, key));
      } catch (err) {
        if (err instanceof ProviderError && err.httpStatus === 404) throw new ProviderError('unsupported', 404);
        throw err;
      }
    },
    forwardMessage: async () => {
      throw new ProviderError('unsupported');
    },
    async updateGroupSettings(groupId, patch) {
      const path = `/group/updateSetting/${instance}${q(groupId)}`;
      if (patch.announce !== undefined) await api(path, 'POST', { action: patch.announce ? 'announcement' : 'not_announcement' });
      if (patch.locked !== undefined) await api(path, 'POST', { action: patch.locked ? 'locked' : 'unlocked' });
      if (patch.ephemeral !== undefined) await api(`/group/toggleEphemeral/${instance}${q(groupId)}`, 'POST', { expiration: patch.ephemeral });
    },
    async setGroupPicture(groupId, image) {
      // Evolution cambia la foto pero no tiene cómo sacarla.
      if (!image) throw new ProviderError('unsupported');
      await api(`/group/updateGroupPicture/${instance}${q(groupId)}`, 'POST', { image: image.url });
    },
    async joinGroup(code) {
      // Evolution responde { accepted: true, groupJid } o un error con el de WhatsApp en el cuerpo
      // ("not-authorized": link reiniciado, "conflict": ya está, ...): se reduce a una etiqueta.
      const r = (await api(`/group/acceptInviteCode/${instance}?inviteCode=${encodeURIComponent(code)}`, 'GET', undefined, { errorReason: inviteFailureOf })) as Json;
      const id = String(r.groupJid ?? r.id ?? (typeof r.accepted === 'string' ? r.accepted : ''));
      if (id && isGroupJid(id)) return { id };
      // Aceptada sin grupo: el grupo pide aprobación de un admin y quedó la solicitud.
      if (r.accepted === true) {
        const e = new ProviderError('provider_error');
        e.reason = 'approval_required';
        throw e;
      }
      throw new ProviderError(r.accepted === false ? 'not_found' : 'provider_error');
    },
    async leaveGroup(groupId) {
      await api(`/group/leaveGroup/${instance}${q(groupId)}`, 'DELETE');
    },
    // Evolution no firma los webhooks: alcanza con el secreto de la URL.
    verifyWebhook: () => true,
    parseWebhook: parseEvolutionWebhook,
  };
}

export function bridgeProvider(
  kind: Extract<ProviderKind, 'waha' | 'evolution'>,
  cfg: BridgeConfig,
  opts: { fetch?: FetchLike; webhookSecret?: string } = {},
): GroupsProvider {
  return kind === 'waha' ? wahaProvider(cfg, opts) : evolutionProvider(cfg, opts);
}
