/**
 * Mensajes de sistema de WhatsApp ("Tu código de seguridad con Ana cambió", "Llamada de voz perdida", "Ana activó
 * los mensajes temporales", "Beto restableció el link de invitación") → el aviso del chat (lib/wa-group-events.ts).
 * Puro: lo usan el webhook de Evolution (lib/groups-provider-bridge.ts) y los tests.
 *
 * De dónde salen:
 * - Baileys los entrega como un WebMessageInfo sin `message`, con `messageStubType` (número o nombre del enum
 *   WebMessageInfo.StubType) y `messageStubParameters` (textos). Evolution 2.3.7 los descarta, en vivo y en el
 *   historial; el parche 0025 de infra/evolution los manda por el webhook con `zsSystem: true` (MESSAGES_UPSERT en
 *   vivo, dentro de MESSAGES_SET en el historial).
 * - Los mensajes temporales de un chat 1:1 llegan como protocolMessage EPHEMERAL_SETTING (con `message`): en el
 *   historial ya venían en MESSAGES_SET; en vivo Evolution los tomaba por una edición y el parche los manda como un
 *   stub CHANGE_EPHEMERAL_SETTING.
 *
 * Los parámetros no son confiables: en Baileys 7 los de participantes son JSON ({"id","phoneNumber"}), en el
 * historial son jids sueltos, y un cambio de número trajo una vez un jid crudo que rompió un JSON.parse de
 * Evolution. Todo se lee con cuidado y lo que no se entiende no es un aviso (nunca rompe la ingesta).
 */
import type { WaGroupEventType } from './wa-group-events';

/** Un aviso como llega del servidor: las personas son "me", dígitos de teléfono o "<dígitos>@lid". */
export interface RawNotice {
  t: WaGroupEventType;
  by?: string;
  who?: string[];
  subject?: string;
  v?: number;
}

/** WebMessageInfo.StubType (WAProto de Baileys 7): solo los que se muestran. */
const STUB: Record<string, number> = {
  GROUP_CREATE: 20,
  GROUP_CHANGE_SUBJECT: 21,
  GROUP_CHANGE_ICON: 22,
  GROUP_CHANGE_INVITE_LINK: 23,
  GROUP_CHANGE_DESCRIPTION: 24,
  GROUP_CHANGE_RESTRICT: 25,
  GROUP_CHANGE_ANNOUNCE: 26,
  GROUP_PARTICIPANT_ADD: 27,
  GROUP_PARTICIPANT_REMOVE: 28,
  GROUP_PARTICIPANT_PROMOTE: 29,
  GROUP_PARTICIPANT_DEMOTE: 30,
  GROUP_PARTICIPANT_INVITE: 31,
  GROUP_PARTICIPANT_LEAVE: 32,
  GROUP_PARTICIPANT_CHANGE_NUMBER: 33,
  E2E_IDENTITY_CHANGED: 38,
  E2E_ENCRYPTED: 39,
  CALL_MISSED_VOICE: 40,
  CALL_MISSED_VIDEO: 41,
  INDIVIDUAL_CHANGE_NUMBER: 42,
  CALL_MISSED_GROUP_VOICE: 45,
  CALL_MISSED_GROUP_VIDEO: 46,
  BIZ_INTRO_TOP: 62,
  BIZ_INTRO_BOTTOM: 63,
  BIZ_NAME_CHANGE: 64,
  BIZ_MOVE_TO_CONSUMER_APP: 65,
  CHANGE_EPHEMERAL_SETTING: 72,
  E2E_ENCRYPTED_NOW: 75,
  BLOCK_CONTACT: 122,
  BIZ_PRIVACY_MODE_INIT_FB: 126,
  BIZ_PRIVACY_MODE_INIT_BSP: 127,
  BIZ_PRIVACY_MODE_TO_FB: 128,
  BIZ_PRIVACY_MODE_TO_BSP: 129,
  EPHEMERAL_KEEP_IN_CHAT: 143,
  GROUP_MEMBERSHIP_JOIN_APPROVAL_MODE: 145,
  GROUP_MEMBER_ADD_MODE: 171,
  PINNED_MESSAGE_IN_CHAT: 177,
};
const STUB_NAME = new Map(Object.entries(STUB).map(([k, v]) => [v, k]));

/** El nombre del tipo de stub (llega como número o como nombre), o '' si no es uno de los que se muestran. */
export function stubName(raw: unknown): string {
  if (typeof raw === 'number' && Number.isInteger(raw)) return STUB_NAME.get(raw) ?? '';
  if (typeof raw !== 'string' || !raw) return '';
  if (/^\d{1,4}$/.test(raw)) return STUB_NAME.get(Number(raw)) ?? '';
  const up = raw.toUpperCase();
  return up in STUB ? up : '';
}

/** Un jid, un teléfono o un lid → dígitos o "<dígitos>@lid"; '' si no se entiende. */
export function noticePerson(raw: unknown): string {
  if (typeof raw !== 'string') return '';
  const s = raw.trim();
  if (!s || s.length > 200) return '';
  if (s === 'me') return 'me';
  const user = s.replace(/:\d+(?=@)/, '').replace(/@.*$/, '');
  const digits = user.replace(/\D/g, '');
  if (!digits || digits.length > 20 || digits !== user.replace(/^\+/, '')) return '';
  if (/@lid$/.test(s)) return `${digits}@lid`;
  if (/@/.test(s) && !/@(s\.whatsapp\.net|c\.us)$/.test(s)) return '';
  return digits.length >= 5 ? digits : '';
}

/**
 * Un parámetro de persona: un jid suelto o (Baileys 7) un JSON con `id` y `phoneNumber`. Gana el teléfono. Un JSON
 * roto o un texto cualquiera no es nadie.
 */
export function paramPerson(raw: unknown): string {
  if (typeof raw !== 'string') return '';
  const s = raw.trim();
  if (s.startsWith('{')) {
    let o: Record<string, unknown> | null = null;
    try {
      const v = JSON.parse(s) as unknown;
      o = v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : null;
    } catch {
      o = null;
    }
    if (!o) return '';
    for (const k of ['phoneNumber', 'pn', 'jid', 'id', 'lid']) {
      const p = noticePerson(o[k]);
      if (p && !/@lid$/.test(p)) return p;
    }
    for (const k of ['id', 'lid']) {
      const p = noticePerson(o[k]);
      if (p) return p;
    }
    return '';
  }
  return noticePerson(s);
}

const onOff = (raw: unknown): number | null => {
  const s = String(raw ?? '').toLowerCase();
  if (s === 'on' || s === 'true' || s === '1') return 1;
  if (s === 'off' || s === 'false' || s === '0') return 0;
  return null;
};

const clean = (s: unknown, max: number) => (typeof s === 'string' ? s.replace(/\s+/g, ' ').trim().slice(0, max) : '');

/**
 * Un stub de WhatsApp → el aviso. `actor`: quién lo hizo ("me", teléfono o "<dígitos>@lid"; en un 1:1, la otra
 * persona si no fue la cuenta). null: no es un aviso que se muestre o no se entiende.
 */
export function noticeFromStub(type: unknown, params: unknown, actor: string, isGroup: boolean): RawNotice | null {
  const name = stubName(type);
  if (!name) return null;
  const list = Array.isArray(params) ? (params as unknown[]).slice(0, 100) : [];
  const people = () => [...new Set(list.map(paramPerson).filter(Boolean))];
  const by = actor ? { by: actor } : {};
  switch (name) {
    case 'GROUP_CREATE': {
      const subject = clean(list[0], 200);
      return isGroup ? { t: 'create', ...by, ...(subject ? { subject } : {}) } : null;
    }
    case 'GROUP_CHANGE_SUBJECT': {
      const subject = clean(list[0], 200);
      return isGroup && subject ? { t: 'subject', ...by, subject } : null;
    }
    case 'GROUP_CHANGE_ICON':
      return isGroup ? { t: 'icon', ...by, v: list.length ? 1 : 0 } : null;
    case 'GROUP_CHANGE_INVITE_LINK':
      return isGroup ? { t: 'inviteLink', ...by } : null;
    case 'GROUP_CHANGE_DESCRIPTION':
      return isGroup ? { t: 'description', ...by } : null;
    case 'GROUP_CHANGE_RESTRICT':
    case 'GROUP_CHANGE_ANNOUNCE':
    case 'GROUP_MEMBERSHIP_JOIN_APPROVAL_MODE': {
      const v = onOff(list[0]);
      if (!isGroup || v === null) return null;
      return { t: name === 'GROUP_CHANGE_RESTRICT' ? 'locked' : name === 'GROUP_CHANGE_ANNOUNCE' ? 'announce' : 'approval', ...by, v };
    }
    case 'GROUP_MEMBER_ADD_MODE': {
      const s = String(list[0] ?? '').toLowerCase();
      const v = s === 'all_member_add' ? 1 : s === 'admin_add' ? 0 : null;
      return isGroup && v !== null ? { t: 'addMode', ...by, v } : null;
    }
    case 'GROUP_PARTICIPANT_ADD':
    case 'GROUP_PARTICIPANT_REMOVE':
    case 'GROUP_PARTICIPANT_PROMOTE':
    case 'GROUP_PARTICIPANT_DEMOTE': {
      const who = people();
      if (!isGroup || !who.length) return null;
      const t = ({ GROUP_PARTICIPANT_ADD: 'add', GROUP_PARTICIPANT_REMOVE: 'remove', GROUP_PARTICIPANT_PROMOTE: 'promote', GROUP_PARTICIPANT_DEMOTE: 'demote' } as const)[name];
      return { t, ...by, who };
    }
    case 'GROUP_PARTICIPANT_INVITE':
    case 'GROUP_PARTICIPANT_LEAVE': {
      const who = people()[0] || actor;
      if (!isGroup || !who) return null;
      return { t: name === 'GROUP_PARTICIPANT_LEAVE' ? 'leave' : 'join', by: who };
    }
    case 'GROUP_PARTICIPANT_CHANGE_NUMBER':
    case 'INDIVIDUAL_CHANGE_NUMBER': {
      // Quién cambió: el autor (en un 1:1, la otra persona); el número nuevo, si vino en los parámetros y es otro.
      const fresh = people().filter((p) => p !== actor && p !== 'me');
      if (!actor || actor === 'me') return null;
      return { t: 'number', by: actor, ...(fresh.length ? { who: fresh.slice(0, 1) } : {}) };
    }
    case 'E2E_IDENTITY_CHANGED': {
      const who = people()[0] || (actor !== 'me' ? actor : '');
      return { t: 'security', ...(who && who !== 'me' ? { by: who } : {}) };
    }
    case 'E2E_ENCRYPTED':
    case 'E2E_ENCRYPTED_NOW':
      return { t: 'encrypted' };
    case 'CALL_MISSED_VOICE':
      return { t: 'missedCall', v: 0 };
    case 'CALL_MISSED_VIDEO':
      return { t: 'missedCall', v: 1 };
    case 'CALL_MISSED_GROUP_VOICE':
      return { t: 'missedCall', v: 2 };
    case 'CALL_MISSED_GROUP_VIDEO':
      return { t: 'missedCall', v: 3 };
    case 'BIZ_INTRO_TOP':
    case 'BIZ_INTRO_BOTTOM':
      return isGroup ? null : { t: 'business', v: 0 };
    case 'BIZ_NAME_CHANGE':
      return isGroup ? null : { t: 'business', v: 1 };
    case 'BIZ_MOVE_TO_CONSUMER_APP':
      return isGroup ? null : { t: 'business', v: 2 };
    case 'BIZ_PRIVACY_MODE_INIT_FB':
    case 'BIZ_PRIVACY_MODE_INIT_BSP':
    case 'BIZ_PRIVACY_MODE_TO_FB':
    case 'BIZ_PRIVACY_MODE_TO_BSP':
      return isGroup ? null : { t: 'business', v: 3 };
    case 'CHANGE_EPHEMERAL_SETTING': {
      const n = Number(String(list[0] ?? '').trim());
      if (!Number.isFinite(n) || n < 0 || n > 31_536_000) return null;
      return { t: 'ephemeral', ...by, v: Math.round(n) };
    }
    case 'BLOCK_CONTACT': {
      const v = onOff(list[0]);
      return !isGroup && v !== null ? { t: 'blocked', by: 'me', v } : null;
    }
    case 'EPHEMERAL_KEEP_IN_CHAT':
      return { t: 'keep', ...by };
    case 'PINNED_MESSAGE_IN_CHAT':
      return { t: 'pin', ...by };
    default:
      return null;
  }
}

/** protocolMessage EPHEMERAL_SETTING (tipo 3) → el aviso de mensajes temporales. null si no es eso. */
export function noticeFromProtocol(proto: unknown, actor: string): RawNotice | null {
  const p = (proto ?? {}) as Record<string, unknown>;
  const type = String(p.type ?? '').toUpperCase();
  if (type !== 'EPHEMERAL_SETTING' && type !== '3') return null;
  const n = Number(p.ephemeralExpiration ?? 0);
  if (!Number.isFinite(n) || n < 0 || n > 31_536_000) return null;
  return { t: 'ephemeral', ...(actor ? { by: actor } : {}), v: Math.round(n) };
}
