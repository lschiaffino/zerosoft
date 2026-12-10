/**
 * Participantes de un grupo de WhatsApp que solo se ven por su lid ("<dígitos>@lid", el id anónimo de WhatsApp,
 * sin teléfono a la vista), para mencionarlos desde el campo (Lines e Inbox). No entran en la lista de miembros
 * (que va por teléfono): el servidor de WhatsApp los da aparte (ChatInfo.lidParticipants) y cada app guarda sus lids
 * (Lines: groups_member_lids; Inbox: la info del chat).
 *
 * El nombre sale de la libreta de la cuenta (wa_contacts) por el lid. La fila del lid es también la de su teléfono
 * cuando se conoce el par (lo enseñan Evolution, los participantes del grupo y los mensajes gemelos de
 * lib/wa-dedupe-run.ts), así que el nombre guardado del teléfono también vale. En Inbox, si la libreta no tiene
 * nombre, el del chat 1:1 con ese teléfono.
 *
 * Nunca sale un teléfono: ni el par (que solo sirve para no repetir a alguien que ya está por teléfono, ni ofrecer
 * la cuenta misma) ni un "nombre" que es un número. Quien no tiene ningún nombre conocido (nunca escribió y WhatsApp
 * no lo nombró) también se lista, con name '' y después de los que tienen nombre: la pantalla lo muestra como
 * "Miembro 1", "Miembro 2"... (labelUnnamedLids en lib/wa-compose-mentions.ts), con su foto si hay, y la mención
 * sale igual con su lid. Sus dígitos nunca se muestran. Server-only.
 */
import { getDb } from './db';
import { displayName, lookupContacts, type ContactRow, type WaApp } from './wa-contacts';

/** Alguien del grupo que se menciona por su lid. */
export interface LidMemberDto {
  /** Lid (dígitos). */
  lid: string;
  /** '' si no se le conoce ningún nombre (la pantalla lo nombra "Miembro N"). */
  name: string;
  /** Foto guardada de la libreta, si tiene (lib/wa-contact-pictures.ts). */
  picture?: string;
}

const LID = /^\d{5,20}$/;
/** Los nombres que se le ponen a un chat 1:1 por lid sin nombre de perfil (lib/groups.ts lidChatName): no nombran a nadie. */
const GENERIC = new Set(['contacto de whatsapp', 'whatsapp contact', 'contato do whatsapp']);

/** Un nombre que se puede mostrar: un renglón, sin ser (ni parecer) un número. '' si no. */
export function lidMemberName(raw: unknown): string {
  const s = typeof raw === 'string' ? raw.replace(/\s+/g, ' ').trim() : '';
  if (!s || /^\+?[\d\s().-]{5,}$/.test(s) || GENERIC.has(s.toLowerCase())) return '';
  return s.slice(0, 120);
}

/**
 * Los participantes por lid que dio el servidor, si son confiables para reemplazar los guardados: el servidor los
 * mandó y el grupo vino con alguien (una respuesta sin nadie, ni por teléfono ni por lid, es un dato roto: quedan los
 * de antes). null: no tocar lo guardado.
 */
export function reportedLids(info: { participants?: ReadonlyArray<unknown>; lidParticipants?: ReadonlyArray<{ lid: string }> } | null | undefined): string[] | null {
  if (!info?.lidParticipants) return null;
  if (!info.lidParticipants.length && !info.participants?.length) return null;
  return cleanLids(info.lidParticipants.map((p) => p.lid));
}

/**
 * Para un proveedor sin datos del grupo (WAHA): los lids de quienes la lista de participantes trae sin teléfono. Una
 * lista vacía es un dato roto (el grupo tiene al menos a la línea): null, no tocar lo guardado.
 */
export function lidsFromParticipants(list: ReadonlyArray<{ phone: string; lid?: string }>): string[] | null {
  if (!list.length) return null;
  return cleanLids(list.filter((p) => !p.phone && p.lid).map((p) => p.lid));
}

/** Los lids guardados, limpios y sin repetir (hasta 2000, como la lista de miembros). */
export function cleanLids(raw: unknown): string[] {
  if (!Array.isArray(raw)) return [];
  const out = new Set<string>();
  for (const v of raw) {
    const d = typeof v === 'string' ? v.replace(/@lid$/i, '').trim() : '';
    if (LID.test(d)) out.add(d);
    if (out.size >= 2000) break;
  }
  return [...out];
}

export interface LidMemberScope {
  app: WaApp;
  /** La cuenta de Inbox o el número de Lines (su libreta). */
  accountId: string;
  /** Inbox: la dueña (para los chats 1:1). */
  ownerId?: string;
}

/**
 * Los participantes por lid de un grupo: primero los que tienen nombre (por nombre), después los que no (name '', por
 * lid, así "Miembro 1" es siempre el mismo mientras el grupo no cambie). `phones`: los que ya están en la lista por teléfono (si la
 * libreta sabe que un lid es uno de ellos, no se repite). `selfPhone`: el teléfono de la cuenta (no se menciona a sí
 * misma).
 */
export async function resolveLidMembers(scope: LidMemberScope, lids: ReadonlyArray<string>, opts: { phones?: ReadonlySet<string>; selfPhone?: string } = {}): Promise<LidMemberDto[]> {
  const list = cleanLids([...lids]);
  if (!list.length) return [];
  const rows = await lookupContacts({ app: scope.app, accountId: scope.accountId }, list).catch(() => new Map<string, ContactRow>());
  const self = (opts.selfPhone ?? '').replace(/\D/g, '');
  const found: Array<{ lid: string; name: string; twin: string; picture: string }> = [];
  for (const lid of list) {
    const r = rows.get(lid);
    const twin = r?.lid === lid ? r.phone : '';
    // Ya está por teléfono, o es la cuenta misma.
    if (twin && (opts.phones?.has(twin) || twin === self)) continue;
    found.push({ lid, name: lidMemberName(displayName(r)), twin, picture: r?.lid === lid ? (r.picture ?? '') : '' });
  }
  // Inbox: sin nombre en la libreta, el del chat 1:1 con su teléfono (como los participantes por teléfono).
  const unnamed = found.filter((m) => !m.name && m.twin);
  if (scope.app === 'inbox' && scope.ownerId && unnamed.length) {
    const byPhone = await inboxDmNames(scope.ownerId, scope.accountId, unnamed.map((m) => m.twin)).catch(() => new Map<string, string>());
    for (const m of unnamed) m.name = byPhone.get(m.twin) ?? '';
  }
  const dto = (m: (typeof found)[number]): LidMemberDto => ({ lid: m.lid, name: m.name, ...(m.picture ? { picture: m.picture } : {}) });
  return [
    ...found.filter((m) => m.name).sort((a, b) => a.name.localeCompare(b.name)).map(dto),
    ...found.filter((m) => !m.name).sort((a, b) => a.lid.localeCompare(b.lid)).map(dto),
  ];
}

/**
 * Inbox: el nombre del chat 1:1 de la cuenta con cada teléfono (sin los que son el número mismo ni los genéricos).
 * Es el nombre que la burbuja le da a quien la libreta conoce sin nombre (por lid o por teléfono); la vista previa,
 * los destacados, la búsqueda y el asistente usan el mismo (resolveTextMentions con `phoneNames`).
 */
export async function inboxDmNames(ownerId: string, accountId: string, phones: ReadonlyArray<string>): Promise<Map<string, string>> {
  const list = [...new Set(phones.filter((p) => /^\d{5,20}$/.test(p)))].slice(0, 500);
  const out = new Map<string, string>();
  if (!ownerId || !accountId || !list.length) return out;
  const rows = (await getDb()
    .prepare(`SELECT handle, title FROM inbox_threads WHERE owner_id = ? AND account_id = ? AND kind = 'dm' AND removed_at IS NULL AND handle IN (${list.map(() => '?').join(',')})`)
    .all(ownerId, accountId, ...list)) as Array<{ handle: string; title: string }>;
  for (const r of rows) {
    const name = r.title && r.title !== r.handle ? lidMemberName(r.title) : '';
    if (name && !out.has(r.handle)) out.set(r.handle, name);
  }
  return out;
}

/** `phoneNames` de resolveTextMentions para Inbox (lib/wa-contacts.ts): los nombres de los chats 1:1 de la dueña. */
export function inboxPhoneNames(ownerId: string): (accountId: string, phones: string[]) => Promise<Map<string, string>> {
  return (accountId, phones) => inboxDmNames(ownerId, accountId, phones);
}
