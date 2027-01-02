/**
 * Groups: proveedor falso para tests y demo. Guarda todo en memoria (en
 * globalThis, para que lo compartan las rutas del mismo proceso) y nunca sale
 * a la red.
 *
 * Solo se activa con GROUPS_FAKE=1 y además NODE_ENV=test o DEMO_MODE=true
 * (mismo patrón que CRM_IMPORT_FAKE). En producción normal nunca.
 *
 * - Conectar muestra un QR y a los ~1,5 s queda "conectado" (como si se
 *   escaneara).
 * - Los teléfonos que terminan en 99 rechazan altas a grupos (privacidad).
 * - Archivar en WhatsApp: queda en fakeArchives() con el mensaje de
 *   referencia; fakeFailArchives(n) hace fallar los próximos n (reintentos).
 * - El webhook acepta eventos ya normalizados: { events: InboundEvent[] }.
 * - Edita, borra para todos, fija y reenvía (lo deja en `sent` para los tests).
 * - Vota en encuestas como WAHA (sendPollVote, kind 'vote' en `sent`); el eco
 *   no llega solo: el test lo manda por el webhook (poll_vote con fromMe).
 * - Entrar por invitación: cualquier código de 6+ letras entra a un grupo
 *   nuevo, salvo los que empiezan con "bad" (link vencido) y los que empiezan
 *   con "approve" (el grupo pide aprobación: queda la solicitud). Un código de
 *   un grupo en el que la línea ya está da "already_member".
 * - Historial guardado (como Evolution con base): solo en los números de Inbox
 *   y con INBOX_FAKE_HISTORY=1, tres chats fijos (uno con 230 mensajes, para
 *   paginar). Sin la variable el historial está vacío.
 * - Libreta de contactos del servidor: un evento `{ type: 'fake_contacts',
 *   contacts: [{ phone?, lid?, name?, about?, groups? }] }` en el webhook la
 *   cambia sin pasar por la app (como si la persona renombrara a alguien en el
 *   teléfono). La devuelven findContacts (historial de Inbox), chatInfo
 *   (nombre, info, participantes con lid y nombre) y participants. `groups`
 *   suma a la persona a esos grupos (solo con lid si no trae teléfono).
 *   `lidGroups: [<grupo>]` al lado de `contacts` deja esos grupos direccionados
 *   por lid (las menciones salen como "@<lid>", ver FakeSent.mentioned).
 * - Mensajes que no se pudieron descifrar (como Evolution con el parche 0002):
 *   un evento `{ type: 'fake_withheld', message: <evento message> }` llega a
 *   la app como `missing` y el número se guarda el mensaje; fetchHistory del
 *   chat lo devuelve como historial (fakeHistoryRequests() lista los pedidos).
 *   `fake_dropped` hace lo mismo sin aviso (un mensaje que se perdió con la
 *   línea caída): solo lo trae un pedido de historial anclado después de él.
 * - Teléfono de la cuenta: todas las líneas falsas son el 15550000001
 *   (FAKE_SELF_PHONE), salvo que un evento `{ type: 'fake_phone', phone }` en
 *   el webhook le dé otro (como vincular otro teléfono). Con eso las pruebas de
 *   "el mismo número en dos workspaces" (lib/groups-line-twins.ts) no chocan con
 *   las demás líneas falsas. fakeHandOver(de, a) pasa la sesión de una línea a
 *   otra (como cuando otra línea toma la instancia del gateway).
 * - Privacidad: `{ type: 'fake_privacy', readreceipts: 'all' | 'none' }` en el
 *   webhook cambia las "Confirmaciones de lectura" de la cuenta (como si se
 *   cambiaran en el teléfono). Las devuelve privacySettings. Marcar leído hace
 *   lo que Baileys: con 'none' el recibo queda 'read-self' (en `sent`).
 * - Confirmaciones por persona en grupos (como Evolution con el parche 0014):
 *   `{ type: 'fake_receipts', providerMessageId, receipts: [{ phone?, lid?,
 *   deliveredAt?, readAt?, playedAt? }] }` en el webhook las guarda (horas en
 *   ISO) y messageReceipts las devuelve; `{ type: 'fake_receipts_unsupported',
 *   on: true }` hace de gateway sin el parche (null, como un 404).
 *   fakeReceiptRequests() cuenta los pedidos.
 * - Mensajes de sistema (como Evolution con el parche 0025): `{ type: 'fake_evolution', body: <webhook de
 *   Evolution> }` pasa por el mismo parser que el servidor real (parseEvolutionWebhook): un stub con
 *   messageStubType, un protocolMessage EPHEMERAL_SETTING, un MESSAGES_SET con avisos del historial. Los eventos
 *   `notice` y `group` ya armados también pasan tal cual.
 */
import { randomUUID } from 'crypto';
import { deflateSync } from 'zlib';
import { FAKE_ANIMATED_STICKER_WEBP, FAKE_STICKER_WEBP } from './wa-sticker-fixtures';
import { FAKE_GIF_MP4 } from './wa-gif-fixtures';
import { fakeLottieWas } from './wa-lottie-fixtures';
import { evolutionForward } from './wa-forward';
import { waMentionPayload } from './wa-mention-jids';
import { FAKE_VIDEO_WEBM } from './wa-video-fixtures';
import {
  PROVIDER_CAPS,
  ProviderError,
  type InviteFailure,
  phoneDigits,
  type ArchiveHealthProbe,
  type ArchiveRef,
  type ConnectState,
  type FullPrivacySettings,
  type GroupInfo,
  type GroupsProvider,
  type HistoryChat,
  type HistorySource,
  type InboundEvent,
  type Participant,
} from './groups-provider';

/** La privacidad de fábrica de WhatsApp (sin las confirmaciones de lectura, que van aparte). */
const FAKE_PRIVACY_DEFAULTS: Omit<FullPrivacySettings, 'readreceipts'> = { last: 'all', online: 'all', profile: 'all', status: 'all', groupadd: 'all' };
import type { GatewayReceipt } from './wa-receipts';
import { parseEvolutionWebhook } from './groups-provider-bridge';
import type { WaEventInfo } from './wa-event';

export function fakeProviderAllowed(): boolean {
  if (process.env.GROUPS_FAKE !== '1') return false;
  return process.env.NODE_ENV === 'test' || process.env.DEMO_MODE === 'true';
}

interface FakeGroup extends GroupInfo {
  participants: Participant[];
  /** Participantes que solo se ven por su lid (sin teléfono). */
  lids?: string[];
  /** Cómo direcciona WhatsApp el grupo (por defecto por teléfono). */
  addressing?: 'pn' | 'lid';
  inviteCode: string;
  ephemeral?: number;
  picture?: string;
  left?: boolean;
}

export interface FakeSent {
  chatId: string;
  text: string;
  kind: 'text' | 'media' | 'reaction' | 'edit' | 'delete' | 'pin' | 'unpin' | 'forward' | 'poll' | 'vote' | 'rsvp' | 'contact' | 'event' | 'event_edit' | 'read' | 'block' | 'archive';
  at: number;
  /** Media: el tipo de mensaje de WhatsApp, el mimetype y si fue en base64 (tests). */
  media?: { kind: string; mimetype: string; base64: boolean; gifPlayback?: boolean; filename?: string };
  /** Teléfonos mencionados (textos en grupos), como los pidió la app. */
  mentions?: string[];
  /** Voto en una encuesta: el id de la encuesta y las opciones, como los recibiría WAHA (sendPollVote). */
  vote?: { pollId: string; options: string[] };
  /** Respuesta a un evento: el id del evento y la respuesta, como la recibiría Evolution con el parche 0020. */
  rsvp?: { eventId: string; response: string };
  eventEdit?: { eventId: string; event: WaEventInfo };
  /** Reenvío: la marca que pidió la app (score y, si va, el original), como la recibe el gateway (tests). */
  forward?: { score: number; key?: { id: string; remoteJid: string; fromMe: boolean } };
  /**
   * Lo que recibiría el servidor de WhatsApp (lib/wa-mention-jids.ts): los JIDs mencionados y el texto con el token
   * de cada uno. Un grupo falso con `addressing: 'lid'` menciona por lid. El id que devuelve termina en
   * "~<jid>,<jid>" (lo ven los e2e en la base).
   */
  mentioned?: string[];
  mentionText?: string;
  /** "@all": la marca que pidió la app; `mentioned` trae entonces a cada participante del grupo, como Evolution (mentionsEveryOne). */
  mentionAll?: boolean;
  /** Marcar leído: el recibo que manda WhatsApp ('read-self' con las confirmaciones apagadas: el otro no lo ve). */
  receipt?: 'read' | 'read-self';
}

interface FakeState {
  connectedAt: number | null;
  /** Teléfono de la cuenta (sin valor: FAKE_SELF_PHONE). */
  phone?: string;
  groups: Map<string, FakeGroup>;
  sent: FakeSent[];
  /** Asuntos de grupos que llegaron por webhook (para chatInfo). */
  chatNames?: Map<string, string>;
  /** Mensajes temporales de los chats 1:1 (segundos), como los dejó la app (tests). */
  chatEphemeral?: Map<string, number>;
  /** Libreta de contactos del servidor (por teléfono o "lid:<dígitos>"). */
  directory?: Map<string, FakeContact>;
  /** Cada archivar o desarchivar que pidió la app, con su mensaje de referencia (tests). */
  archives?: FakeArchive[];
  /** Cuántos archivar seguidos fallan (el servidor no responde): para probar los reintentos. */
  failArchives?: number;
  /** Con qué falla (por defecto 'unreachable'; 'app_state_unavailable': la línea no puede sincronizar el archivado). */
  failArchivesCode?: 'unreachable' | 'app_state_unavailable' | 'no_last_message';
  /** Lo que responde archiveHealth (sin valor: la línea sana; null: el gateway no lo informa). */
  appState?: ArchiveHealthProbe | null;
  /** "Confirmaciones de lectura" de la cuenta (sin valor: prendidas). */
  readReceipts?: 'all' | 'none';
  /** El resto de Ajustes › Privacidad (sin valor: los de fábrica de WhatsApp). */
  privacy?: Omit<FullPrivacySettings, 'readreceipts'>;
  /** Cada cambio de privacidad que pidió la app (tests). */
  privacyUpdates?: FullPrivacySettings[];
  /** Mensajes que "no se pudieron descifrar", por chat: los devuelve fetchHistory. */
  withheld?: Map<string, InboundEvent[]>;
  /** Cada pedido de historial que hizo la app (tests). */
  historyRequests?: FakeHistoryRequest[];
  /** Confirmaciones por persona de cada mensaje propio en un grupo (fake_receipts). */
  receipts?: Map<string, GatewayReceipt[]>;
  /** Gateway sin el parche 0014: messageReceipts devuelve null. */
  receiptsUnsupported?: boolean;
  /** Cuántas veces la app pidió confirmaciones (tests). */
  receiptRequests?: number;
  /** El perfil propio (Ajustes › Perfil). Sin valor: FAKE_OWN_PROFILE. */
  profile?: { name: string; about: string; picture: string };
}

/** El perfil con el que arranca toda línea falsa: nombre e info de ejemplo, sin foto. */
export const FAKE_OWN_PROFILE = { name: 'zerosoft', about: 'Hey there! I am using WhatsApp.', picture: '' } as const;

export interface FakeHistoryRequest {
  chatId: string;
  count: number;
  after?: number;
  /** "Cargar mensajes anteriores": el mensaje desde el que se pidió. */
  anchorId?: string;
  at: number;
}

export interface FakeArchive {
  chatId: string;
  archive: boolean;
  last?: ArchiveRef;
  /** Última actividad del chat que llegó (segundos), cuando no hubo mensaje de referencia. */
  activity?: number;
  /** Se mandó el rango solo con la hora (reintento de un envío que el teléfono no tomó). */
  forceRange?: boolean;
  at: number;
}

export interface FakeContact {
  phone?: string;
  lid?: string;
  name?: string;
  about?: string;
}

function directoryOf(s: FakeState): Map<string, FakeContact> {
  return (s.directory ??= new Map());
}

function findContact(s: FakeState, key: { phone?: string; lid?: string }): FakeContact | undefined {
  const dir = directoryOf(s);
  return (key.phone ? dir.get(key.phone) : undefined) ?? (key.lid ? dir.get(`lid:${key.lid}`) ?? [...dir.values()].find((c) => c.lid === key.lid) : undefined);
}

/** Aplica un `fake_contacts` del webhook a la libreta (y a los grupos que nombra). */
function applyFakeContacts(s: FakeState, raw: unknown): void {
  const list = Array.isArray(raw) ? raw : [];
  const dir = directoryOf(s);
  for (const r of list.slice(0, 500)) {
    const c = (r ?? {}) as { phone?: unknown; lid?: unknown; name?: unknown; about?: unknown; groups?: unknown };
    const phone = String(c.phone ?? '').replace(/\D/g, '');
    const lid = String(c.lid ?? '').replace(/\D/g, '');
    if (!phone && !lid) continue;
    const prev = findContact(s, { phone, lid }) ?? {};
    const next: FakeContact = {
      ...prev,
      ...(phone ? { phone } : {}),
      ...(lid ? { lid } : {}),
      ...(typeof c.name === 'string' ? { name: c.name } : {}),
      ...(typeof c.about === 'string' ? { about: c.about } : {}),
    };
    if (next.phone) {
      dir.delete(`lid:${next.lid ?? ''}`);
      dir.set(next.phone, next);
    } else dir.set(`lid:${next.lid}`, next);
    for (const gid of Array.isArray(c.groups) ? c.groups.map(String) : []) {
      if (!gid.endsWith('@g.us')) continue;
      let g = s.groups.get(gid);
      if (!g) {
        g = { id: gid, name: s.chatNames?.get(gid) ?? '', description: '', participants: [{ phone: '15550000001', role: 'superadmin' }], inviteCode: randomUUID().slice(0, 8) };
        s.groups.set(gid, g);
      }
      if (next.phone) {
        if (!g.participants.some((p) => p.phone === next.phone)) g.participants.push({ phone: next.phone, role: 'member' });
      } else if (next.lid && !(g.lids ??= []).includes(next.lid)) g.lids.push(next.lid);
    }
  }
}

const store = ((globalThis as unknown as { __groupsFake?: Map<string, FakeState> }).__groupsFake ??= new Map());

const QR_SVG =
  'data:image/svg+xml;base64,' +
  Buffer.from(
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 21 21" shape-rendering="crispEdges"><rect width="21" height="21" fill="#fff"/><path fill="#000" d="M0 0h7v7H0zM14 0h7v7h-7zM0 14h7v7H0zM2 2h3v3H2zM16 2h3v3h-3zM2 16h3v3H2zM9 1h1v1H9zM11 3h2v1h-2zM8 8h5v1H8zM9 10h1v3H9zM12 11h3v1h-3zM15 14h2v2h-2zM18 17h2v3h-2zM10 16h3v1h-3z"/><path fill="#fff" d="M1 1h5v5H1zM15 1h5v5h-5zM1 15h5v5H1z"/><path fill="#000" d="M2 2h3v3H2zM16 2h3v3h-3zM2 16h3v3H2z"/></svg>',
  ).toString('base64');

function seedGroups(): Map<string, FakeGroup> {
  const g = new Map<string, FakeGroup>();
  const add = (id: string, name: string, phones: string[]) =>
    g.set(id, {
      id,
      name,
      description: '',
      participants: phones.map((phone, i) => ({ phone, role: i === 0 ? 'superadmin' : 'member', name: '' })),
      inviteCode: randomUUID().slice(0, 8),
    });
  add('120363000000000001@g.us', 'Acme support', ['15550000001', '15550001001', '15550001002']);
  add('120363000000000002@g.us', 'Globex onboarding', ['15550000001', '15550002001']);
  return g;
}

/** El teléfono que tienen todas las líneas falsas mientras una prueba no les da otro (`fake_phone`). */
export const FAKE_SELF_PHONE = '15550000001';

/** La sesión de `fromId` pasa a `toId` (la de `toId`, si había, se descarta). */
export function fakeHandOver(fromId: string, toId: string): void {
  const s = store.get(fromId);
  if (!s) {
    store.delete(toId);
    return;
  }
  store.set(toId, s);
  store.delete(fromId);
}

function stateFor(numberId: string): FakeState {
  let s = store.get(numberId);
  if (!s) {
    s = { connectedAt: null, groups: seedGroups(), sent: [] };
    store.set(numberId, s);
  }
  return s;
}

/** Los mensajes temporales de un chat 1:1 del número falso (tests); undefined si la app nunca los cambió. */
export function fakeChatEphemeral(numberId: string, chatId: string): number | undefined {
  return stateFor(numberId).chatEphemeral?.get(chatId);
}

/** Lo que mandó el número falso (tests). */
export function fakeSent(numberId: string): FakeSent[] {
  return stateFor(numberId).sent;
}

/** Los archivar/desarchivar que recibió el número falso, con la referencia que mandó la app (tests). */
export function fakeArchives(numberId: string): FakeArchive[] {
  return (stateFor(numberId).archives ??= []);
}

/** Mensajes anteriores que "tiene el teléfono" de un chat de prueba (los que empiezan con FAKE_OLDER_PREFIX). */
export const FAKE_OLDER_TOTAL = 70;
export const FAKE_OLDER_PREFIX = '1777';
export const FAKE_OLDER_FAIL_PREFIX = '1778';
/** Un chat cuyo número empieza así tiene un teléfono que nunca contesta los pedidos de historial. */
export const FAKE_SILENT_PREFIX = '1779';
/** Un chat cuyo número empieza así está en un gateway que no acepta nuestra ancla (sin el parche 0006). */
export const FAKE_ELSEWHERE_PREFIX = '1776';

/** Saca los mensajes que el teléfono falso se guardó de un chat y cumplen `keep`, como historial. */
function takeWithheld(s: FakeState, chatId: string, keep: (e: Extract<InboundEvent, { type: 'message' }>) => boolean): InboundEvent[] {
  const all = (s.withheld?.get(chatId) ?? []) as Array<Extract<InboundEvent, { type: 'message' }>>;
  const out = all.filter(keep);
  const rest = all.filter((e) => !keep(e));
  if (rest.length) s.withheld!.set(chatId, rest);
  else s.withheld?.delete(chatId);
  return out.map((e) => ({ ...e, history: true }));
}

/**
 * El historial anterior del teléfono falso, sin estado: un chat cuyo número empieza con FAKE_OLDER_PREFIX tiene
 * FAKE_OLDER_TOTAL mensajes de texto anteriores a lo que haya, con ids "old-<chat>-<n>" (n = 1 el más nuevo). Se
 * devuelven los `count` anteriores al ancla; pasado el último, nada. Con FAKE_OLDER_FAIL_PREFIX el teléfono no
 * responde. Los demás chats no tienen historial anterior.
 */
export function fakeOlderHistory(chatId: string, anchor: { id: string; timestamp: number }, count: number): InboundEvent[] {
  const digits = chatId.replace(/@.*/, '');
  if (digits.startsWith(FAKE_OLDER_FAIL_PREFIX)) throw new ProviderError('unreachable');
  if (!digits.startsWith(FAKE_OLDER_PREFIX)) return [];
  const m = new RegExp(`^old-${digits}-(\\d+)$`).exec(anchor.id);
  const from = m ? Number(m[1]) + 1 : 1;
  // El primero es un minuto anterior al primer ancla; cada uno, un minuto antes que el siguiente.
  const base = m ? anchor.timestamp + Number(m[1]) * 60 : anchor.timestamp;
  const isGroup = chatId.endsWith('@g.us');
  const out: InboundEvent[] = [];
  for (let n = from; n <= FAKE_OLDER_TOTAL && out.length < Math.max(1, count); n++) {
    out.push({
      type: 'message',
      chatId,
      isGroup,
      fromMe: n % 4 === 0,
      senderPhone: n % 4 === 0 || isGroup ? '' : digits,
      senderName: n % 4 === 0 ? '' : 'Contacto de prueba',
      providerMessageId: `old-${digits}-${n}`,
      body: `Mensaje anterior ${n}`,
      timestamp: new Date((base - n * 60) * 1000).toISOString(),
      history: true,
    } as InboundEvent);
  }
  return out;
}

/** Los pedidos de historial que recibió el número falso (tests). */
export function fakeHistoryRequests(numberId: string): FakeHistoryRequest[] {
  return (stateFor(numberId).historyRequests ??= []);
}

/** Cuántas veces la app le pidió al número las confirmaciones de un mensaje (tests). */
export function fakeReceiptRequests(numberId: string): number {
  return stateFor(numberId).receiptRequests ?? 0;
}

/** Un `fake_withheld` del webhook: el número se guarda el mensaje y la app se entera de que falta. */
function withhold(s: FakeState, raw: unknown): InboundEvent | null {
  const m = (raw ?? {}) as Partial<Extract<InboundEvent, { type: 'message' }>>;
  if (typeof m.chatId !== 'string' || typeof m.providerMessageId !== 'string' || !m.chatId || !m.providerMessageId) return null;
  const msg = { ...m, type: 'message' } as Extract<InboundEvent, { type: 'message' }>;
  const map = (s.withheld ??= new Map());
  map.set(m.chatId, [...(map.get(m.chatId) ?? []), msg]);
  return { type: 'missing', chatId: m.chatId, messageId: m.providerMessageId, fromMe: m.fromMe === true, ...(m.timestamp ? { timestamp: m.timestamp } : {}) };
}

/** Los próximos `n` archivar del número falso fallan con 'unreachable' (u otro código) (tests). */
export function fakeFailArchives(numberId: string, n: number, code: 'unreachable' | 'app_state_unavailable' | 'no_last_message' = 'unreachable'): void {
  stateFor(numberId).failArchives = Math.max(0, n);
  stateFor(numberId).failArchivesCode = code;
}

/** Lo que informa archiveHealth del número falso (undefined: sana; null: el gateway no lo dice) (tests). */
export function fakeSetAppState(numberId: string, probe: ArchiveHealthProbe | null | undefined): void {
  stateFor(numberId).appState = probe;
}

/** Estado de un grupo del número falso (tests). */
const CRC_TABLE = Array.from({ length: 256 }, (_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});

function crc32(buf: Buffer): number {
  let c = 0xffffffff;
  for (const b of buf) c = CRC_TABLE[(c ^ b) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

/** PNG de un degradé (para las fotos del proveedor falso). */
export function fakePng(width = 320, height = 200, seed = 0): Buffer {
  const chunk = (type: string, data: Buffer) => {
    const len = Buffer.alloc(4);
    len.writeUInt32BE(data.length);
    const td = Buffer.concat([Buffer.from(type, 'ascii'), data]);
    const crc = Buffer.alloc(4);
    crc.writeUInt32BE(crc32(td));
    return Buffer.concat([len, td, crc]);
  };
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr.writeUInt8(8, 8);
  ihdr.writeUInt8(2, 9);
  const raw = Buffer.alloc((width * 3 + 1) * height);
  for (let y = 0; y < height; y++) {
    const row = y * (width * 3 + 1);
    for (let x = 0; x < width; x++) {
      raw[row + 1 + x * 3] = (40 + seed * 37 + (x * 180) / width) & 255;
      raw[row + 2 + x * 3] = (90 + (y * 120) / height) & 255;
      raw[row + 3 + x * 3] = (160 - (x * 60) / width) & 255;
    }
  }
  return Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk('IHDR', ihdr), chunk('IDAT', deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]);
}

/** Un segundo de silencio en WAV (audio del proveedor falso). */
function fakeWav(seconds = 2): Buffer {
  const rate = 8000;
  const n = rate * seconds;
  const b = Buffer.alloc(44 + n);
  b.write('RIFF', 0);
  b.writeUInt32LE(36 + n, 4);
  b.write('WAVEfmt ', 8);
  b.writeUInt32LE(16, 16);
  b.writeUInt16LE(1, 20);
  b.writeUInt16LE(1, 22);
  b.writeUInt32LE(rate, 24);
  b.writeUInt32LE(rate, 28);
  b.writeUInt16LE(1, 32);
  b.writeUInt16LE(8, 34);
  b.write('data', 36);
  b.writeUInt32LE(n, 40);
  b.fill(128, 44);
  return b;
}

const fakeMediaReleased = new Set<string>();
const fakeMediaTries = new Map<string, number>();

/**
 * Lo que se mandó con bytes (base64), por id del mensaje: como WhatsApp, bajar un archivo propio devuelve ese mismo
 * archivo (no uno inventado). Inbox no guarda copia al mandar y lo baja de acá; sin esto, la burbuja pasaba de la
 * foto mandada a una inventada. En globalThis (la ruta que manda y la que sirve el archivo son módulos distintos) y
 * con tope, para que el proceso de los e2e no crezca sin fin.
 */
const fakeSentMedia = ((globalThis as unknown as { __groupsFakeSentMedia?: Map<string, { data: Buffer; mimetype: string; filename: string }> }).__groupsFakeSentMedia ??= new Map());
const FAKE_SENT_MEDIA_MAX = 200;

function keepSentMedia(id: string, media: { base64?: string; mimetype: string; filename: string }): void {
  if (!media.base64) return;
  fakeSentMedia.set(id, { data: Buffer.from(media.base64, 'base64'), mimetype: media.mimetype, filename: media.filename });
  while (fakeSentMedia.size > FAKE_SENT_MEDIA_MAX) fakeSentMedia.delete(fakeSentMedia.keys().next().value as string);
}

function fakeMedia(id: string): { data: Buffer; mimetype: string; filename: string } {
  const sent = fakeSentMedia.get(id);
  if (sent) return sent;
  // "gone-": el gateway ya no tiene el mensaje (Evolution: "Message not found" tras volver a vincular la línea).
  if (id.startsWith('gone-')) throw new ProviderError('not_found');
  // "hold-": el gateway no responde (falla pasajera) hasta que un webhook { type: 'fake_media_release', id } lo libera.
  // Para probar "Bajar de nuevo".
  if (id.startsWith('hold-') && !fakeMediaReleased.has(id)) throw new ProviderError('unreachable');
  // "failN-": las primeras N veces el gateway no responde (falla pasajera), después baja bien. Para probar el reintento.
  const failN = /^fail(\d)-/.exec(id);
  if (failN) {
    const seen = (fakeMediaTries.get(id) ?? 0) + 1;
    fakeMediaTries.set(id, seen);
    if (seen <= Number(failN[1])) throw new ProviderError('unreachable');
  }
  // "off-": la sesión del gateway está cerrada (la línea hay que volver a vincularla).
  if (id.startsWith('off-')) {
    const err = new ProviderError('provider_error', 400);
    err.reason = 'offline';
    throw err;
  }
  // El tipo sale de lo que sigue al prefijo de falla: "fail1-aud-…" es un audio que falla una vez.
  const kind = id.replace(/^fail\d-/, '');
  if (kind.startsWith('gif-')) return { data: FAKE_GIF_MP4, mimetype: 'video/mp4', filename: '' };
  if (kind.startsWith('mov-')) return { data: FAKE_VIDEO_WEBM, mimetype: 'video/webm', filename: '' };
  // "lot-": un sticker Lottie como los de WhatsApp (un ZIP con la animación en JSON).
  if (kind.startsWith('lot-')) return { data: fakeLottieWas(), mimetype: 'application/was', filename: '' };
  if (kind.startsWith('astk-')) return { data: FAKE_ANIMATED_STICKER_WEBP, mimetype: 'image/webp', filename: '' };
  if (kind.startsWith('stk-')) return { data: FAKE_STICKER_WEBP, mimetype: 'image/webp', filename: '' };
  if (kind.startsWith('aud-')) return { data: fakeWav(), mimetype: 'audio/wav', filename: 'audio.wav' };
  // "gs-": un documento de un tipo que no está en la lista de subidas (un script de Apps Script), con el tipo que un
  // navegador ejecutaría: se guarda igual y solo se baja.
  if (kind.startsWith('gs-')) return { data: Buffer.from('function main() {\n  return 1;\n}\n'), mimetype: 'application/javascript', filename: 'script.gs' };
  if (kind.startsWith('doc-') || kind.startsWith('vid-')) return { data: Buffer.from('%PDF-1.4\n% archivo de prueba\n'), mimetype: 'application/pdf', filename: 'documento.pdf' };
  return { data: fakePng(480, 320, id.length % 5), mimetype: 'image/png', filename: 'foto.png' };
}

/** Foto de perfil falsa: un cuadrado de color que sale del número (data URL, nunca sale a la red). */
function fakePicture(digits: string): string {
  let h = 0;
  for (const c of digits) h = (h * 31 + c.charCodeAt(0)) % 360;
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="64" height="64" viewBox="0 0 64 64"><rect width="64" height="64" fill="hsl(${h} 45% 55%)"/><circle cx="32" cy="26" r="12" fill="#fff" fill-opacity=".85"/><rect x="14" y="42" width="36" height="22" rx="11" fill="#fff" fill-opacity=".85"/></svg>`;
  return `data:image/svg+xml;base64,${Buffer.from(svg).toString('base64')}`;
}

export function fakeGroupState(numberId: string, groupId: string): (GroupInfo & { ephemeral?: number; picture?: string; left?: boolean; participants: Participant[] }) | null {
  return stateFor(numberId).groups.get(groupId) ?? null;
}

export function resetFakeProvider(): void {
  store.clear();
}

/** Chats del historial falso: id, nombre, grupo y cantidad de mensajes. */
export const FAKE_HISTORY_CHATS: ReadonlyArray<{ chatId: string; name: string; isGroup: boolean; count: number }> = [
  { chatId: '5491170000001@s.whatsapp.net', name: 'Historial Ana', isGroup: false, count: 230 },
  { chatId: '5491170000002@s.whatsapp.net', name: 'Historial Beto', isGroup: false, count: 15 },
  { chatId: '120363000000000001@g.us', name: 'Historial Asado', isGroup: true, count: 40 },
];

/** Mensaje `n` (0 = el más viejo) de un chat del historial falso: uno por hora, terminando hace un día. */
function fakeHistoryEvent(c: (typeof FAKE_HISTORY_CHATS)[number], n: number): InboundEvent {
  const at = Date.UTC(2026, 0, 1) + n * 3600_000;
  const fromMe = n % 3 === 0;
  return {
    type: 'message',
    chatId: c.chatId,
    isGroup: c.isGroup,
    chatName: c.isGroup ? c.name : undefined,
    fromMe,
    senderPhone: fromMe ? '15550000001' : c.isGroup ? '5491170000009' : phoneDigits(c.chatId),
    senderName: fromMe ? '' : c.isGroup ? 'Tío Beto' : c.name,
    providerMessageId: `HIST${phoneDigits(c.chatId).slice(-4)}${String(n).padStart(4, '0')}`,
    body: `${c.name} mensaje ${n + 1}`,
    timestamp: new Date(at).toISOString(),
    history: true,
  } as InboundEvent;
}

function fakeHistory(s: FakeState): HistorySource {
  const on = process.env.INBOX_FAKE_HISTORY === '1';
  const chats = on ? FAKE_HISTORY_CHATS : [];
  const page = (remoteJid: string, size: number, p: number) => {
    const c = chats.find((x) => x.chatId === remoteJid);
    if (!c) return { events: [] as InboundEvent[], more: false, total: 0 };
    // Como findMessages: la página 1 son los más nuevos.
    const end = Math.max(0, c.count - (p - 1) * size);
    const start = Math.max(0, end - size);
    const events = Array.from({ length: end - start }, (_, i) => fakeHistoryEvent(c, start + i));
    return { events, more: start > 0, total: c.count };
  };
  return {
    async chats(p, size) {
      return chats.slice(p * size, (p + 1) * size).map(
        (c): HistoryChat => ({ remoteJid: c.chatId, chatId: c.chatId, isGroup: c.isGroup, name: c.name, pictureUrl: '', unread: 0, lastAt: Math.floor(Date.UTC(2026, 0, 1) / 1000) + c.count * 3600 }),
      );
    },
    async messages(remoteJid, limit, p = 1) {
      return page(remoteJid, limit, p).events;
    },
    async messagePage(remoteJid, size, p) {
      return page(remoteJid, size, p);
    },
    async contacts(p, size) {
      const all = [...directoryOf(s).values()];
      return all.slice(p * size, (p + 1) * size).map((c) => ({
        chatId: c.phone ? `${c.phone}@s.whatsapp.net` : `${c.lid}@lid`,
        name: c.name ?? '',
        pictureUrl: '',
        ...(c.lid ? { lid: c.lid } : {}),
        ...(c.phone ? { phone: c.phone } : {}),
      }));
    },
    async picture(chatId) {
      const digits = chatId.replace(/@.*/, '').replace(/\D/g, '');
      return /[02468]$/.test(digits) && !chatId.endsWith('@g.us') ? fakePicture(digits) : '';
    },
  };
}

export function fakeProvider(numberId: string, opts: { instantConnect?: boolean } = {}): GroupsProvider {
  const s = stateFor(numberId);
  const group = (id: string) => {
    // Un grupo que llegó por webhook y no está en memoria: se crea al vuelo.
    let g = s.groups.get(id);
    if (!g) {
      if (!id.endsWith('@g.us')) throw new ProviderError('not_found', 404);
      g = { id, name: '', description: '', participants: [{ phone: '15550000001', role: 'superadmin' }], inviteCode: randomUUID().slice(0, 8) };
      s.groups.set(id, g);
    }
    return g;
  };
  const connected = () => s.connectedAt !== null && (opts.instantConnect || Date.now() - s.connectedAt >= 1500);
  const requireConnected = () => {
    if (!connected()) throw new ProviderError('not_connected');
  };
  const send = (chatId: string, text: string, kind: FakeSent['kind'], media?: FakeSent['media']) => {
    requireConnected();
    s.sent.push({ chatId, text, kind, at: Date.now(), ...(media ? { media } : {}) });
    return { id: `fake-out-${randomUUID()}` };
  };
  /** Lo que mandaría Evolution con menciones (texto o pie, y los JIDs), según cómo direcciona el grupo (lib/wa-mention-jids.ts). */
  const fakeMentionWire = (chatId: string, text: string, mentions: string[]) => {
    const g = chatId.endsWith('@g.us') ? s.groups.get(chatId) : undefined;
    const members = g
      ? [
          ...g.participants.map((p) => ({ phone: p.phone, lid: findContact(s, { phone: p.phone })?.lid })),
          ...(g.lids ?? []).map((lid) => ({ phone: findContact(s, { lid })?.phone ?? '', lid })),
        ]
      : [];
    return waMentionPayload(text, mentions, g ? { addressing: g.addressing ?? 'pn', members } : null);
  };
  /**
   * "@all" como Evolution (mentionsEveryOne): menciona el id de cada participante del grupo (por lid en un grupo por
   * lid). El texto queda como se escribió, salvo los "@<teléfono>" sueltos, que se direccionan igual que siempre.
   */
  const fakeMentionAll = (chatId: string, text: string, mentions: string[]) => {
    const g = chatId.endsWith('@g.us') ? s.groups.get(chatId) : undefined;
    const wire = mentions.length ? fakeMentionWire(chatId, text, mentions) : { text, mentioned: [] as string[] };
    if (!g) return wire;
    const lidGroup = g.addressing === 'lid';
    const everyone = [
      ...g.participants.map((p) => {
        const lid = findContact(s, { phone: p.phone })?.lid;
        return lidGroup && lid ? `${lid}@lid` : `${p.phone}@s.whatsapp.net`;
      }),
      ...(g.lids ?? []).map((lid) => `${lid}@lid`),
    ];
    return { text: wire.text, mentioned: [...new Set(everyone)] };
  };

  async function state(): Promise<ConnectState> {
    if (s.connectedAt === null) return { status: 'disconnected' };
    return connected() ? { status: 'connected', phone: s.phone ?? FAKE_SELF_PHONE } : { status: 'qr', qr: QR_SVG };
  }

  return {
    kind: 'fake',
    caps: PROVIDER_CAPS.fake,
    ...(numberId.startsWith('inbox-') ? { history: fakeHistory(s) } : {}),
    /**
     * Datos inventados: los grupos sembrados con su nombre; uno que llegó por
     * webhook, "Grupo NNNN". Foto (un SVG de color) solo si el número termina
     * en par, para probar las dos caras del avatar.
     */
    async chatInfo(chatId) {
      const digits = chatId.replace(/@.*/, '').replace(/\D/g, '');
      const pic = /[02468]$/.test(digits) ? fakePicture(digits) : '';
      if (chatId.endsWith('@g.us')) {
        const g = s.groups.get(chatId);
        if (g) {
          const participants = g.participants.map((p) => {
            const c = findContact(s, { phone: p.phone });
            return { phone: p.phone, role: p.role, ...(c?.lid ? { lid: c.lid } : {}), ...(c?.name ? { name: c.name } : {}) };
          });
          const lidParticipants = (g.lids ?? []).map((lid) => {
            const c = findContact(s, { lid });
            return { lid, ...(c?.name ? { name: c.name } : {}) };
          });
          return {
            name: g.name || s.chatNames?.get(chatId) || `Grupo ${digits.slice(-4)}`,
            about: g.description ?? '',
            // Una foto puesta con setGroupPicture vuelve como una imagen inventada distinta (como WhatsApp, que da
            // su propia URL); sacada, sin foto.
            pictureUrl: g.picture === undefined ? pic : g.picture ? (g.picture.startsWith('data:') ? g.picture : fakePicture(g.picture)) : '',
            participants,
            ...(lidParticipants.length ? { lidParticipants } : {}),
            size: g.participants.length + (g.lids?.length ?? 0),
            announce: g.announce ?? false,
            locked: g.locked ?? false,
            ephemeral: g.ephemeral ?? 0,
          };
        }
        return { name: s.chatNames?.get(chatId) ?? `Grupo ${digits.slice(-4)}`, about: '', pictureUrl: pic, participants: [{ phone: '15550000001', role: 'superadmin' }], size: 1 };
      }
      const known = findContact(s, { phone: digits });
      return { name: known?.name ?? '', about: known?.about ?? (digits.endsWith('1') ? '' : 'Disponible'), pictureUrl: pic };
    },
    /** Foto de una persona: la misma que su chat 1:1 (solo números que terminan en par). */
    async profilePicture(chatId) {
      requireConnected();
      const digits = chatId.replace(/@.*/, '').replace(/\D/g, '');
      return /[02468]$/.test(digits) && !chatId.endsWith('@g.us') ? fakePicture(digits) : '';
    },
    async connect() {
      s.connectedAt = s.connectedAt ?? Date.now();
      return state();
    },
    state,
    /**
     * Código para vincular desde el teléfono: 8 letras que salen del número (siempre el mismo para el mismo número).
     * Pedirlo vuelve a esperar al teléfono, que "lo escribe" en un momento (como el QR).
     */
    async pairingCode(phone) {
      const digits = phoneDigits(phone);
      if (digits.length < 8 || digits.length > 15) throw new ProviderError('invalid_phone');
      if (s.connectedAt === null) throw new ProviderError('not_connected');
      s.connectedAt = Date.now();
      return digits.slice(-8).padStart(8, '0').replace(/\d/g, (d) => 'ABCDEFGHJK'[Number(d)]);
    },
    async disconnect() {
      s.connectedAt = null;
    },
    sendText: async (chatId, text, o) => {
      const r = send(chatId, text, 'text');
      if (o?.forward) s.sent[s.sent.length - 1].forward = evolutionForward(o.forward).forward;
      if (o?.mentionAll && chatId.endsWith('@g.us')) {
        const wire = fakeMentionAll(chatId, text, o.mentions ?? []);
        Object.assign(s.sent[s.sent.length - 1], { mentions: [...(o.mentions ?? [])], mentionAll: true, mentioned: wire.mentioned, mentionText: wire.text });
        // El id lleva los JIDs y la marca "~all" (los e2e la leen en provider_message_id).
        return { id: `${r.id}~${wire.mentioned.join(',')}~all` };
      }
      if (o?.mentions?.length) {
        const wire = fakeMentionWire(chatId, text, o.mentions);
        Object.assign(s.sent[s.sent.length - 1], { mentions: [...o.mentions], mentioned: wire.mentioned, mentionText: wire.text });
        // El id del mensaje lleva los JIDs mencionados: así un e2e (otro proceso) los ve en la base, en provider_message_id.
        return { id: `${r.id}~${wire.mentioned.join(',')}` };
      }
      return r;
    },
    sendMedia: async (chatId, media) => {
      const r = send(chatId, media.caption ?? media.filename, 'media', { kind: media.kind ?? '', mimetype: media.mimetype, base64: Boolean(media.base64), filename: media.filename, ...(media.gifPlayback ? { gifPlayback: true } : {}) });
      if (media.forward) s.sent[s.sent.length - 1].forward = evolutionForward(media.forward).forward;
      if (media.caption && media.mentionAll && chatId.endsWith('@g.us') && media.kind !== 'sticker' && media.kind !== 'voice' && media.kind !== 'audio') {
        const wire = fakeMentionAll(chatId, media.caption, media.mentions ?? []);
        Object.assign(s.sent[s.sent.length - 1], { mentions: [...(media.mentions ?? [])], mentionAll: true, mentioned: wire.mentioned, mentionText: wire.text });
        const id = `${r.id}~${wire.mentioned.join(',')}~all`;
        keepSentMedia(id, media);
        return { id };
      }
      if (media.caption && media.mentions?.length && media.kind !== 'sticker' && media.kind !== 'voice' && media.kind !== 'audio') {
        // Menciones en el pie, como Evolution (sendMedia con `mentioned`): el id lleva los JIDs, igual que en sendText.
        const wire = fakeMentionWire(chatId, media.caption, media.mentions);
        Object.assign(s.sent[s.sent.length - 1], { mentions: [...media.mentions], mentioned: wire.mentioned, mentionText: wire.text });
        const id = `${r.id}~${wire.mentioned.join(',')}`;
        keepSentMedia(id, media);
        return { id };
      }
      const out = media.kind === 'sticker' ? { id: `stk-${r.id}` } : media.gifPlayback ? { id: `gif-${r.id}` } : r;
      keepSentMedia(out.id, media);
      return out;
    },
    react: async (chatId, _id, emoji) => {
      send(chatId, emoji, 'reaction');
    },
    sendTemplate: async () => {
      throw new ProviderError('unsupported');
    },
    sendPoll: async (chatId, poll) => send(chatId, `${poll.question} [${poll.options.join(' | ')}]`, 'poll'),
    // Como WAHA: el voto sale y el eco llega después por el webhook (un test lo manda con fromMe: true). Un id de
    // encuesta que empieza con "novote" falla como un motor que no vota (501).
    sendPollVote: async (chatId, pollId, options) => {
      requireConnected();
      if (pollId.startsWith('novote')) throw new ProviderError('unsupported', 501);
      send(chatId, options.join(' | '), 'vote');
      s.sent[s.sent.length - 1].vote = { pollId, options: [...options] };
    },
    // Un nombre que empieza con "noevent" falla como un Evolution sin el parche 0015 (404).
    sendEvent: async (chatId, ev) => {
      requireConnected();
      if (ev.name.startsWith('noevent')) throw new ProviderError('unsupported', 404);
      return send(chatId, [ev.name, ev.start, ev.end ?? '', ev.location?.name ?? ''].join(' | '), 'event');
    },
    // Como Evolution con el parche 0020: sale y no vuelve eco ({ confirmed }). Un id de evento que empieza con "norsvp"
    // falla como un Evolution sin el parche (404); uno que empieza con "goneevent", como un evento que el servidor no
    // tiene (llegó antes de vincular la línea: 400).
    sendEventResponse: async (chatId, eventId, response) => {
      requireConnected();
      if (eventId.startsWith('norsvp')) throw new ProviderError('unsupported', 404);
      if (eventId.startsWith('goneevent')) throw new ProviderError('not_found', 400);
      send(chatId, response, 'rsvp');
      s.sent[s.sent.length - 1].rsvp = { eventId, response };
      return { confirmed: true as const };
    },
    // Como Evolution con el parche 0022: sale y no vuelve eco. Un id que empieza con "noedit" falla como un Evolution
    // sin el parche (404); uno que empieza con "goneevent", como un evento que el servidor no tiene (400).
    editEvent: async (chatId, eventId, ev) => {
      requireConnected();
      if (eventId.startsWith('noedit')) throw new ProviderError('unsupported', 404);
      if (eventId.startsWith('goneevent')) throw new ProviderError('not_found', 400);
      send(chatId, ev.canceled ? 'canceled' : [ev.name, ev.start, ev.end ?? '', ev.location?.name ?? ''].join(' | '), 'event_edit');
      s.sent[s.sent.length - 1].eventEdit = { eventId, event: { ...ev } };
    },
    sendContact: async (chatId, contacts) => send(chatId, contacts.map((c) => `${c.name} +${c.phone}`).join(' | '), 'contact'),
    markRead: async (chatId, ids) => {
      send(chatId, ids.join(','), 'read');
      // Como Baileys readMessages: con las confirmaciones apagadas, el recibo es 'read-self'.
      s.sent[s.sent.length - 1].receipt = s.readReceipts === 'none' ? 'read-self' : 'read';
    },
    privacySettings: async () => {
      requireConnected();
      return { readReceipts: s.readReceipts ?? 'all' };
    },
    fullPrivacy: async () => {
      requireConnected();
      return { ...FAKE_PRIVACY_DEFAULTS, ...s.privacy, readreceipts: s.readReceipts ?? 'all' };
    },
    updatePrivacy: async (next) => {
      requireConnected();
      s.privacyUpdates = [...(s.privacyUpdates ?? []), next].slice(-50);
      const { readreceipts, ...rest } = next;
      s.readReceipts = readreceipts;
      s.privacy = rest;
    },
    /**
     * El perfil propio. Cambiarlo lo guarda (la foto como data URL, que vuelve como pictureUrl). Un nombre que empieza
     * con "fail" falla como un servidor que no responde, para probar el error.
     */
    ownProfile: async () => {
      requireConnected();
      const p = s.profile ?? FAKE_OWN_PROFILE;
      return { name: p.name, about: p.about, pictureUrl: p.picture };
    },
    updateOwnProfile: async (patch) => {
      requireConnected();
      if (patch.name?.toLowerCase().startsWith('fail')) throw new ProviderError('unreachable');
      const p = { ...(s.profile ?? FAKE_OWN_PROFILE) };
      if (patch.name !== undefined) p.name = patch.name;
      if (patch.about !== undefined) p.about = patch.about;
      if (patch.picture !== undefined) p.picture = patch.picture ? `data:${patch.picture.mimetype};base64,${patch.picture.data}` : '';
      s.profile = p;
    },
    messageReceipts: async (_chatId, providerMessageId) => {
      requireConnected();
      s.receiptRequests = (s.receiptRequests ?? 0) + 1;
      if (s.receiptsUnsupported) return null;
      return (s.receipts?.get(providerMessageId) ?? []).map((r) => ({ ...r }));
    },
    blockContact: async (chatId, block) => void send(chatId, block ? 'block' : 'unblock', 'block'),
    // Para probar "Chat nuevo": un teléfono que termina en 0000000 no tiene WhatsApp; el resto sí.
    checkNumber: async (phone) => {
      requireConnected();
      const digits = phone.replace(/\D/g, '');
      return /0{7}$/.test(digits) ? { exists: false } : { exists: true, jid: `${digits}@s.whatsapp.net` };
    },
    archiveChat: async (chatId, archive, last, _altId, activity, opts) => {
      requireConnected();
      if (s.failArchives) {
        s.failArchives--;
        // 'no_last_message': lo que responde Evolution sin un mensaje de referencia (500, "Last message not found").
        if (s.failArchivesCode === 'no_last_message') throw new ProviderError('provider_error', 500);
        throw new ProviderError(s.failArchivesCode ?? 'unreachable');
      }
      (s.archives ??= []).push({ chatId, archive, ...(last ? { last } : {}), ...(activity ? { activity } : {}), ...(opts?.forceRange ? { forceRange: true } : {}), at: Date.now() });
      void send(chatId, archive ? 'archive' : 'unarchive', 'archive');
    },
    archiveHealth: async () => {
      if (s.appState !== undefined) return s.appState;
      return { connection: s.connectedAt ? 'open' : 'close', hasKeyId: true, hasKey: true, missingKeys: 0, regularLow: 1 };
    },
    sendPresence: async () => undefined,
    /** El historial del chat "desde el teléfono": lo que se guardó con fake_withheld, como historial. */
    fetchHistory: async (chatId, o) => {
      requireConnected();
      (s.historyRequests ??= []).push({ chatId, count: o.count, ...(o.after ? { after: o.after } : {}), ...(o.anchor ? { anchorId: o.anchor.id } : {}), at: Date.now() });
      const digits = chatId.replace(/@.*/, '');
      // Un teléfono que no contesta: el pedido sale y no llega nada (como Evolution, que responde después por el webhook).
      if (digits.startsWith(FAKE_SILENT_PREFIX)) return { requestId: `fake-hist-${randomUUID()}` };
      // Un gateway sin el parche del ancla que no tiene nuestro mensaje: pide desde otro suyo.
      if (o.anchor && digits.startsWith(FAKE_ELSEWHERE_PREFIX)) return { requestId: `fake-hist-${randomUUID()}`, anchorId: `gw-${randomUUID()}` };
      // Con ancla: los mensajes anteriores a ese ("Cargar mensajes anteriores", "Traer mensajes que faltan"), y los que
      // el teléfono se guardó (fake_withheld, fake_dropped) si son anteriores al ancla.
      if (o.anchor) {
        const before = takeWithheld(s, chatId, (e) => !e.timestamp || Date.parse(e.timestamp) / 1000 < o.anchor!.timestamp);
        return { requestId: `fake-hist-${randomUUID()}`, anchorId: o.anchor.id, events: [...before, ...fakeOlderHistory(chatId, o.anchor, o.count)] };
      }
      const events = (s.withheld?.get(chatId) ?? []).map((e) => ({ ...e, history: true }));
      s.withheld?.delete(chatId);
      return { requestId: `fake-hist-${randomUUID()}`, events };
    },
    /** Archivos inventados según el prefijo del id: "gone-" no está, "aud-" audio, "vid-" o "doc-" documento, "stk-"/"astk-" sticker, "gif-" un GIF (MP4), "mov-" un video (WebM), el resto una foto. */
    async fetchMedia(ref) {
      return fakeMedia(ref.providerMessageId);
    },
    listTemplates: async () => [],
    async listGroups() {
      requireConnected();
      return [...s.groups.values()]
        .filter((g) => !g.left)
        .map((g) => ({ id: g.id, name: g.name, description: g.description, announce: g.announce ?? false, locked: g.locked ?? false }));
    },
    async createGroup(name, phones) {
      requireConnected();
      const id = `1203630${Date.now()}${Math.floor(Math.random() * 1000)}@g.us`;
      const g: FakeGroup = {
        id,
        name,
        description: '',
        participants: [
          { phone: '15550000001', role: 'superadmin' },
          ...phones.filter((p) => !p.endsWith('99')).map((phone) => ({ phone: phoneDigits(phone), role: 'member' as const })),
        ],
        inviteCode: randomUUID().slice(0, 8),
      };
      s.groups.set(id, g);
      return { id, name };
    },
    async participants(groupId) {
      requireConnected();
      return group(groupId).participants.map((p) => ({ ...p, name: p.name || findContact(s, { phone: p.phone })?.name || '' }));
    },
    async updateParticipants(groupId, action, phones) {
      requireConnected();
      const g = group(groupId);
      // Como WhatsApp: si la cuenta está en el grupo y no es admin, rechaza el pedido entero.
      const self = g.participants.find((p) => p.phone === '15550000001');
      if (self && self.role === 'member') throw new ProviderError('not_group_admin', 403);
      return phones.map((raw) => {
        const phone = phoneDigits(raw);
        const i = g.participants.findIndex((p) => p.phone === phone);
        if (action === 'add') {
          if (phone.endsWith('99')) return { phone, ok: false, error: 'whatsapp_403' };
          if (i < 0) g.participants.push({ phone, role: 'member' });
          return { phone, ok: true };
        }
        if (i < 0) return { phone, ok: false, error: 'not_member' };
        if (action === 'remove') g.participants.splice(i, 1);
        else g.participants[i].role = action === 'promote' ? 'admin' : 'member';
        return { phone, ok: true };
      });
    },
    async inviteLink(groupId, revoke) {
      requireConnected();
      const g = group(groupId);
      if (revoke) g.inviteCode = randomUUID().slice(0, 8);
      return `https://chat.whatsapp.com/FAKE${g.inviteCode}`;
    },
    async updateGroup(groupId, patch) {
      requireConnected();
      const g = group(groupId);
      // Como WhatsApp: con "Editar la info del grupo: solo admins", una línea que es miembro no cambia el nombre.
      const member = g.participants.find((p) => p.phone === '15550000001')?.role === 'member';
      if (member && g.locked) throw new ProviderError('not_group_admin', 403);
      if (patch.name !== undefined) g.name = patch.name;
      if (patch.description !== undefined) g.description = patch.description;
    },
    async editMessage(chatId, providerMessageId, text) {
      send(chatId, `${providerMessageId}:${text}`, 'edit');
    },
    async deleteMessage(chatId, providerMessageId) {
      send(chatId, providerMessageId, 'delete');
    },
    async pinMessage(chatId, providerMessageId, pin) {
      // Un id que empieza con "nopin" falla como un Evolution sin el parche 0016 (404): queda fijado solo en zerosoft.
      if (providerMessageId.startsWith('nopin')) throw new ProviderError('unsupported', 404);
      send(chatId, providerMessageId, pin ? 'pin' : 'unpin');
    },
    forwardMessage: async (toChatId, _fromChatId, providerMessageId) => send(toChatId, providerMessageId, 'forward'),
    async updateGroupSettings(groupId, patch) {
      requireConnected();
      const g = group(groupId);
      // Como WhatsApp: quién escribe y quién edita, solo un admin; los mensajes temporales, también un miembro si el
      // grupo deja editar a todos.
      const member = g.participants.find((p) => p.phone === '15550000001')?.role === 'member';
      if (member && (patch.announce !== undefined || patch.locked !== undefined || g.locked)) throw new ProviderError('not_group_admin', 403);
      if (patch.announce !== undefined) g.announce = patch.announce;
      if (patch.locked !== undefined) g.locked = patch.locked;
      if (patch.ephemeral !== undefined) g.ephemeral = patch.ephemeral;
    },
    async setChatEphemeral(chatId, seconds) {
      requireConnected();
      if (chatId.endsWith('@g.us')) throw new ProviderError('not_found', 404);
      (s.chatEphemeral ??= new Map()).set(chatId, seconds);
    },
    async setGroupPicture(groupId, image) {
      requireConnected();
      const g = group(groupId);
      if (g.locked && g.participants.find((p) => p.phone === '15550000001')?.role === 'member') throw new ProviderError('not_group_admin', 403);
      g.picture = image?.url ?? '';
    },
    async joinGroup(code) {
      requireConnected();
      const fail = (reason: InviteFailure, c: 'not_found' | 'provider_error', status: number) => {
        const e = new ProviderError(c, status);
        e.reason = reason;
        return e;
      };
      if (code.toLowerCase().startsWith('bad')) throw fail('invite_invalid', 'not_found', 404);
      if (code.toLowerCase().startsWith('approve')) throw fail('approval_required', 'provider_error', 400);
      const existing = [...s.groups.values()].find((g) => g.inviteCode === code.replace(/^FAKE/, ''));
      if (existing && !existing.left && existing.participants.some((p) => p.phone === '15550000001')) throw fail('already_member', 'provider_error', 409);
      if (existing) {
        existing.left = false;
        if (!existing.participants.some((p) => p.phone === '15550000001')) existing.participants.push({ phone: '15550000001', role: 'member' });
        return { id: existing.id, name: existing.name };
      }
      const id = `1203631${Date.now()}${Math.floor(Math.random() * 1000)}@g.us`;
      const name = `Invited ${code.slice(0, 6)}`;
      s.groups.set(id, {
        id,
        name,
        description: '',
        participants: [
          { phone: '15550009000', role: 'superadmin' },
          { phone: '15550000001', role: 'member' },
        ],
        inviteCode: code,
      });
      return { id, name };
    },
    async leaveGroup(groupId) {
      requireConnected();
      const g = group(groupId);
      g.left = true;
      g.participants = g.participants.filter((p) => p.phone !== '15550000001');
    },
    verifyWebhook: () => true,
    parseWebhook(body) {
      const events = (body as { events?: unknown })?.events;
      if (!Array.isArray(events)) return [];
      // La libreta del servidor cambia sin que la app se entere (la trae el repaso diario).
      for (const e of events) {
        if ((e as { type?: unknown })?.type !== 'fake_contacts') continue;
        applyFakeContacts(s, (e as { contacts?: unknown }).contacts);
        const lidGroups = (e as { lidGroups?: unknown }).lidGroups;
        for (const gid of Array.isArray(lidGroups) ? lidGroups.map(String) : []) {
          const g = s.groups.get(gid);
          if (g) g.addressing = 'lid';
        }
      }
      // La privacidad también (la app la lee al conectar, en el repaso diario o pasado un día).
      for (const e of events) {
        const ev = (e ?? {}) as { type?: unknown; readreceipts?: unknown };
        if (ev.type === 'fake_privacy' && (ev.readreceipts === 'all' || ev.readreceipts === 'none')) s.readReceipts = ev.readreceipts;
        // { type: 'fake_privacy', last: 'none', ... }: el resto, como si se cambiara en el teléfono.
        if (ev.type === 'fake_privacy') {
          const e2 = ev as Record<string, unknown>;
          const next = { ...FAKE_PRIVACY_DEFAULTS, ...s.privacy };
          for (const k of ['last', 'profile', 'status'] as const) if (['all', 'contacts', 'contact_blacklist', 'none'].includes(String(e2[k]))) next[k] = e2[k] as typeof next[typeof k];
          if (e2.online === 'all' || e2.online === 'match_last_seen') next.online = e2.online;
          if (['all', 'contacts', 'contact_blacklist'].includes(String(e2.groupadd))) next.groupadd = e2.groupadd as typeof next.groupadd;
          s.privacy = next;
        }
      }
      // Otro teléfono para la cuenta (el próximo estado lo informa).
      for (const e of events) {
        const ev = (e ?? {}) as { type?: unknown; phone?: unknown };
        if (ev.type === 'fake_phone' && typeof ev.phone === 'string' && /^\d{6,15}$/.test(ev.phone)) s.phone = ev.phone;
      }
      // Las confirmaciones por persona que el gateway guardó (parche 0014): no pasan por la app, se piden.
      for (const e of events) {
        const ev = (e ?? {}) as { type?: unknown; providerMessageId?: unknown; receipts?: unknown; on?: unknown };
        if (ev.type === 'fake_receipts_unsupported') s.receiptsUnsupported = ev.on !== false;
        if (ev.type !== 'fake_receipts' || typeof ev.providerMessageId !== 'string' || !Array.isArray(ev.receipts)) continue;
        const list = (ev.receipts as Array<Record<string, unknown>>).map((r) => {
          const pick = (k: string) => (typeof r?.[k] === 'string' ? (r[k] as string) : undefined);
          const out: GatewayReceipt = {};
          for (const k of ['phone', 'lid', 'deliveredAt', 'readAt', 'playedAt'] as const) {
            const v = pick(k);
            if (v) out[k] = v;
          }
          return out;
        });
        (s.receipts ??= new Map()).set(ev.providerMessageId, list);
      }
      const out = events.flatMap((e): InboundEvent[] => {
        const t = (e as { type?: unknown })?.type;
        if (t === 'fake_media_release') {
          fakeMediaReleased.add(String((e as { id?: unknown }).id ?? ''));
          return [];
        }
        // Un grupo armado por el test (asunto y participantes con su rol): la cuenta puede quedar sin ser admin.
        if (t === 'fake_group') {
          const ev = e as { chatId?: unknown; name?: unknown; participants?: unknown };
          const id = String(ev.chatId ?? '');
          if (id.endsWith('@g.us') && Array.isArray(ev.participants)) {
            const participants = (ev.participants as Array<{ phone?: unknown; role?: unknown }>)
              .map((p) => ({ phone: phoneDigits(String(p?.phone ?? '')), role: (p?.role === 'admin' || p?.role === 'superadmin' ? p.role : 'member') as 'member' | 'admin' | 'superadmin' }))
              .filter((p) => p.phone);
            const name = typeof ev.name === 'string' ? ev.name : '';
            s.groups.set(id, { id, name, description: '', participants, inviteCode: randomUUID().slice(0, 8) });
            if (name) (s.chatNames ??= new Map()).set(id, name);
          }
          return [];
        }
        if (t === 'fake_withheld') {
          const missing = withhold(s, (e as { message?: unknown }).message);
          return missing ? [missing] : [];
        }
        // Un mensaje que nunca llegó a la app y sin aviso (la línea estaba caída): solo lo tiene el teléfono.
        if (t === 'fake_dropped') {
          withhold(s, (e as { message?: unknown }).message);
          return [];
        }
        if (t === 'fake_evolution') return parseEvolutionWebhook((e as { body?: unknown }).body);
        return ['message', 'reaction', 'status', 'participants', 'group', 'notice', 'session', 'edit', 'revoke', 'call', 'poll_vote', 'event_response', 'event_edit', 'contact', 'presence', 'archive', 'read', 'missing', 'pin'].includes(String(t))
          ? [e as InboundEvent]
          : [];
      });
      // El asunto que llegó con el mensaje es el que devuelve chatInfo (como el servidor real).
      for (const e of out) {
        if (e.type === 'message' && e.isGroup && e.chatName) (s.chatNames ??= new Map()).set(e.chatId, e.chatName);
      }
      return out;
    },
  };
}
