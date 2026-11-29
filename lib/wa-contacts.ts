/**
 * Contactos de WhatsApp por cuenta: Inbox (una cuenta personal) y Lines (un
 * número del equipo). Es la libreta que usan las dos apps para nombrar lo
 * que de otro modo sería un número: chats 1:1 que solo tienen el teléfono,
 * participantes de grupos, remitentes y menciones ("@<dígitos>").
 *
 * Cada fila es una persona: teléfono, lid (el id anónimo de WhatsApp, cuando
 * se conoce) o los dos. Se llena de varias fuentes:
 * - los contactos del servidor de WhatsApp (findContacts) al conectar, en la
 *   importación del historial y en el repaso diario (lib/wa-contacts-refresh.ts);
 * - el nombre de perfil (pushName) de cada mensaje que llega, con el lid de
 *   quien manda cuando WhatsApp lo da;
 * - los participantes de los grupos (findGroupInfos), que traen la
 *   equivalencia lid ↔ teléfono.
 *
 * Nombre para mostrar: el de la libreta del teléfono si el servidor lo da;
 * si no, el de perfil. Al cambiar, se renombran los chats y miembros que
 * tenían el nombre anterior (o ninguno): un nombre puesto a mano queda.
 * Server-only.
 */
import { randomUUID } from 'crypto';
import { getDb } from './db';
import { hiddenMentions, mentionCandidates, mentionSomeone, mentionYou, replaceMentions, type MentionMap } from './wa-mentions';

export type WaApp = 'inbox' | 'lines';

/** De quién es la libreta: la cuenta de Inbox o el número de Lines, y su workspace o dueña. */
export interface ContactScope {
  app: WaApp;
  accountId: string;
  userId: string;
}

export interface ContactInput {
  phone?: string;
  lid?: string;
  /** Nombre en la libreta del teléfono (o el de la cuenta de empresa). */
  saved?: string;
  /** Nombre de perfil (pushName). */
  push?: string;
  /**
   * El nombre de perfil viene de un mensaje viejo (historial, importación): completa el que falta pero no pisa el
   * que ya hay. Si no, volver a importar una línea le devolvía a un contacto el nombre que tenía hace meses.
   */
  pushIfEmpty?: boolean;
  /** "Info" (estado) del contacto. */
  about?: string;
  pictureUrl?: string;
}

export interface ContactRow {
  id: string;
  app: WaApp;
  account_id: string;
  user_id: string;
  phone: string;
  lid: string;
  saved_name: string;
  push_name: string;
  about: string;
  picture_url: string;
  updated_at: string;
  /** Copia guardada de la foto de perfil (lib/wa-contact-pictures.ts). */
  picture?: string;
  picture_src?: string;
  picture_at?: string | null;
}

/** Un contacto cuyo nombre para mostrar cambió (para renombrar chats y miembros). */
export interface Renamed {
  phone: string;
  lid: string;
  before: string;
  after: string;
}

export function displayName(r: Pick<ContactRow, 'saved_name' | 'push_name'> | undefined | null): string {
  if (!r) return '';
  return (r.saved_name || r.push_name || '').trim();
}

function cleanPhone(raw: unknown): string {
  const d = String(raw ?? '').replace(/\D/g, '');
  return d.length >= 8 && d.length <= 15 ? d : '';
}

function cleanLid(raw: unknown): string {
  const d = String(raw ?? '').replace(/@.*$/, '').replace(/\D/g, '');
  return d.length >= 5 && d.length <= 20 ? d : '';
}

function cleanName(raw: unknown): string {
  const s = typeof raw === 'string' ? raw.replace(/\s+/g, ' ').trim() : '';
  // Un "nombre" que es un número no nombra a nadie.
  if (!s || /^\+?[\d\s().-]{5,}$/.test(s)) return '';
  return s.slice(0, 120);
}

/**
 * Junta los datos de la misma persona dentro de una tanda (varios mensajes de
 * quien escribe mucho son una sola escritura).
 */
export function mergeInputs(items: ContactInput[]): ContactInput[] {
  const out: ContactInput[] = [];
  const byPhone = new Map<string, ContactInput>();
  const byLid = new Map<string, ContactInput>();
  for (const raw of items) {
    const phone = cleanPhone(raw.phone);
    const lid = cleanLid(raw.lid);
    if (!phone && !lid) continue;
    const hit = (phone && byPhone.get(phone)) || (lid && byLid.get(lid)) || null;
    const next: ContactInput = hit ?? {};
    if (phone) next.phone = phone;
    if (lid) next.lid = lid;
    if (cleanName(raw.saved)) next.saved = cleanName(raw.saved);
    // Un nombre de un mensaje vivo de la misma tanda le gana al de uno del historial.
    if (cleanName(raw.push) && !(raw.pushIfEmpty && next.push && !next.pushIfEmpty)) {
      next.push = cleanName(raw.push);
      next.pushIfEmpty = raw.pushIfEmpty === true;
    }
    if (typeof raw.about === 'string') next.about = raw.about;
    if (raw.pictureUrl) next.pictureUrl = raw.pictureUrl;
    if (!hit) out.push(next);
    if (next.phone) byPhone.set(next.phone, next);
    if (next.lid) byLid.set(next.lid, next);
  }
  return out;
}

/**
 * Guarda lo que se sabe de cada contacto (completa, nunca borra un dato con
 * un vacío). Si una fila solo tenía el lid y llega el teléfono (o al revés),
 * se juntan. Devuelve los contactos cuyo nombre para mostrar cambió.
 */
export async function rememberContacts(scope: ContactScope, items: ContactInput[], now = new Date()): Promise<Renamed[]> {
  const db = getDb();
  const at = now.toISOString();
  const renamed: Renamed[] = [];
  // ¿Se aprendió un par lid ↔ teléfono nuevo? Cambia quién es interno (lib/internal-contacts.ts): se marca una vez.
  let learned = false;
  for (const it of mergeInputs(items).slice(0, 5000)) {
    const phone = it.phone ?? '';
    const lid = it.lid ?? '';
    try {
      const rows = (await db
        .prepare(
          `SELECT * FROM wa_contacts WHERE app = ? AND account_id = ? AND phone = ? AND ? <> ''
           UNION
           SELECT * FROM wa_contacts WHERE app = ? AND account_id = ? AND lid = ? AND ? <> ''
           LIMIT 4`,
        )
        .all(scope.app, scope.accountId, phone, phone, scope.app, scope.accountId, lid, lid)) as unknown as ContactRow[];
      // La fila principal es la del teléfono; una fila suelta del lid se junta con ella.
      const main = rows.find((r) => phone && r.phone === phone) ?? rows[0];
      const extra = rows.filter((r) => r !== main);
      const base: ContactRow | undefined = main;
      const merged = {
        phone: phone || base?.phone || extra.find((r) => r.phone)?.phone || '',
        lid: lid || base?.lid || extra.find((r) => r.lid)?.lid || '',
        saved_name: it.saved ?? (base?.saved_name || extra.find((r) => r.saved_name)?.saved_name || ''),
        push_name: (it.pushIfEmpty && (base?.push_name || extra.find((r) => r.push_name)?.push_name)) || it.push || base?.push_name || extra.find((r) => r.push_name)?.push_name || '',
        about: it.about !== undefined ? it.about.slice(0, 1000) : (base?.about ?? ''),
        picture_url: it.pictureUrl ? it.pictureUrl.slice(0, 2000) : (base?.picture_url ?? ''),
      };
      const before = displayName(base ?? extra[0]);
      const after = displayName(merged);
      // Un par nuevo, o una fila con su propio par que se junta con esta (ese par deja de estar): cambia la libreta.
      if (merged.phone && merged.lid && !(base && base.phone === merged.phone && base.lid === merged.lid)) learned = true;
      if (extra.some((r) => r.phone && r.lid)) learned = true;
      if (extra.length) {
        await db.prepare(`DELETE FROM wa_contacts WHERE id IN (${extra.map(() => '?').join(',')})`).run(...extra.map((r) => r.id));
        // La foto guardada de la fila que se junta pasa a la principal (si esta no tenía).
        const pic = extra.find((r) => r.picture);
        if (base && !base.picture && pic) {
          await db.prepare('UPDATE wa_contacts SET picture = ?, picture_src = ?, picture_at = ? WHERE id = ?').run(pic.picture ?? '', pic.picture_src ?? '', pic.picture_at ?? null, base.id);
        }
      }
      if (base) {
        const same =
          base.phone === merged.phone &&
          base.lid === merged.lid &&
          base.saved_name === merged.saved_name &&
          base.push_name === merged.push_name &&
          base.about === merged.about &&
          base.picture_url === merged.picture_url;
        if (!same) {
          await db
            .prepare('UPDATE wa_contacts SET phone = ?, lid = ?, saved_name = ?, push_name = ?, about = ?, picture_url = ?, updated_at = ? WHERE id = ?')
            .run(merged.phone, merged.lid, merged.saved_name, merged.push_name, merged.about, merged.picture_url, at, base.id);
        }
      } else {
        await db
          .prepare(
            `INSERT INTO wa_contacts (id, app, account_id, user_id, phone, lid, saved_name, push_name, about, picture_url, updated_at)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?) ON CONFLICT DO NOTHING`,
          )
          .run(`wac_${randomUUID().replace(/-/g, '').slice(0, 20)}`, scope.app, scope.accountId, scope.userId, merged.phone, merged.lid, merged.saved_name, merged.push_name, merged.about, merged.picture_url, at);
      }
      if (after && after !== before) renamed.push({ phone: merged.phone, lid: merged.lid, before, after });
    } catch {
      // Un contacto roto (o dos escrituras a la vez sobre el mismo) no frena el resto.
    }
  }
  if (learned) {
    await db
      .prepare('INSERT INTO wa_lid_stamps (app, scope, updated_at) VALUES (?, ?, ?) ON CONFLICT(app, scope) DO UPDATE SET updated_at = excluded.updated_at')
      .run(scope.app, scope.userId, at)
      .catch(() => undefined);
  }
  return renamed;
}

/** Contactos por dígitos (teléfono o lid): cada fila queda bajo los dos. */
export async function lookupContacts(scope: Pick<ContactScope, 'app' | 'accountId'>, digits: string[]): Promise<Map<string, ContactRow>> {
  const out = new Map<string, ContactRow>();
  const list = [...new Set(digits.filter((d) => /^\d{5,20}$/.test(d)))].slice(0, 2000);
  const db = getDb();
  for (let i = 0; i < list.length; i += 200) {
    const chunk = list.slice(i, i + 200);
    const marks = chunk.map(() => '?').join(',');
    const rows = (await db
      // Dos búsquedas por índice (teléfono y lid) en vez de un OR que recorre la libreta de la cuenta.
      .prepare(
        `SELECT * FROM wa_contacts WHERE app = ? AND account_id = ? AND phone IN (${marks})
         UNION
         SELECT * FROM wa_contacts WHERE app = ? AND account_id = ? AND lid IN (${marks})`,
      )
      .all(scope.app, scope.accountId, ...chunk, scope.app, scope.accountId, ...chunk)) as unknown as ContactRow[];
    for (const r of rows) {
      if (r.phone) out.set(r.phone, r);
      if (r.lid) out.set(r.lid, r);
    }
  }
  return out;
}

/** Nombres para mostrar por teléfono ('' si no se conoce). */
export async function namesByPhone(scope: Pick<ContactScope, 'app' | 'accountId'>, phones: string[]): Promise<Map<string, string>> {
  const rows = await lookupContacts(scope, phones);
  const out = new Map<string, string>();
  for (const p of phones) {
    const n = displayName(rows.get(p));
    if (n) out.set(p, n);
  }
  return out;
}

/** El teléfono que corresponde a un lid ('' si no se sabe). */
export async function phoneForLid(scope: Pick<ContactScope, 'app' | 'accountId'>, lid: string): Promise<string> {
  const d = cleanLid(lid);
  if (!d) return '';
  const r = (await getDb().prepare("SELECT phone FROM wa_contacts WHERE app = ? AND account_id = ? AND lid = ? AND phone <> ''").get(scope.app, scope.accountId, d)) as
    | { phone: string }
    | undefined;
  return r?.phone ?? '';
}

/** Teléfonos guardados como mencionados (los lids van como "<dígitos>@lid"). */
function explicitPhones(items: Array<{ mentions?: unknown }>): Set<string> {
  const out = new Set<string>();
  for (const it of items) if (Array.isArray(it.mentions)) for (const m of it.mentions) if (typeof m === 'string' && /^\d{8,15}$/.test(m)) out.add(m);
  return out;
}

/**
 * A quién son las menciones de una tanda de mensajes: dígitos → nombre y
 * teléfono. Un id guardado como mencionado que es un teléfono queda aunque no
 * se conozca el nombre (se muestra el teléfono). Un lid que no se conoce queda
 * sin nombre ni teléfono: se muestra como "alguien", nunca con sus dígitos.
 */
export async function mentionTargets(scope: Pick<ContactScope, 'app' | 'accountId'>, items: Array<{ body: string; mentions?: unknown }>): Promise<MentionMap> {
  const candidates = mentionCandidates(items);
  if (!candidates.length) return {};
  const rows = await lookupContacts(scope, candidates);
  const phones = explicitPhones(items);
  const hidden = new Set(items.flatMap((it) => hiddenMentions(it)));
  const out: MentionMap = {};
  for (const d of candidates) {
    const r = rows.get(d);
    if (r && (displayName(r) || r.phone)) out[d] = { name: displayName(r), phone: r.phone };
    else if (phones.has(d)) out[d] = { name: '', phone: d };
    else if (hidden.has(d)) out[d] = { name: '', phone: '' };
  }
  return out;
}

/**
 * Mensajes de quien solo vino con su lid: el teléfono, si la libreta ya lo
 * conoce (una consulta por lid distinto de la tanda).
 */
export async function resolveLidSenders<E extends { type: string }>(scope: Pick<ContactScope, 'app' | 'accountId'>, events: E[]): Promise<E[]> {
  const cache = new Map<string, string>();
  const out: E[] = [];
  for (const e of events) {
    const m = e as unknown as { type: string; fromMe?: boolean; senderPhone?: string; senderLid?: string };
    if (m.type === 'message' && !m.fromMe && !m.senderPhone && m.senderLid) {
      if (!cache.has(m.senderLid)) cache.set(m.senderLid, await phoneForLid(scope, m.senderLid).catch(() => ''));
      const phone = cache.get(m.senderLid) ?? '';
      out.push(phone ? ({ ...e, senderPhone: phone } as E) : e);
    } else out.push(e);
  }
  return out;
}

/** "Alguien" en el idioma del dueño de la cuenta (para los textos que arma el servidor). */
export async function someoneWord(userId: string): Promise<string> {
  try {
    const row = (await getDb().prepare('SELECT locale FROM users WHERE id = ?').get(userId)) as { locale?: string | null } | undefined;
    return mentionSomeone(row?.locale);
  } catch {
    return mentionSomeone('en');
  }
}

/** "Vos" en el idioma de la persona (la mención a la cuenta misma). */
export async function youWord(userId: string): Promise<string> {
  try {
    const row = (await getDb().prepare('SELECT locale FROM users WHERE id = ?').get(userId)) as { locale?: string | null } | undefined;
    return mentionYou(row?.locale);
  } catch {
    return mentionYou('en');
  }
}

/**
 * La cuenta misma en las menciones, como la muestra la burbuja: en Inbox
 * "@Vos" (el teléfono de la cuenta de WhatsApp de la persona); en Lines, el
 * nombre de la línea (o "@Vos" si no tiene). `userId`: para el idioma.
 */
export function mentionSelf(app: WaApp, userId: string): (accountId: string) => Promise<{ phone: string; label: string } | null> {
  return async (accountId) => {
    const db = getDb();
    const row =
      app === 'inbox'
        ? ((await db.prepare("SELECT address AS phone, '' AS name FROM inbox_accounts WHERE id = ?").get(accountId)) as { phone?: string; name?: string } | undefined)
        : ((await db.prepare('SELECT phone, name FROM groups_numbers WHERE id = ?').get(accountId)) as { phone?: string; name?: string } | undefined);
    const phone = String(row?.phone ?? '').replace(/\D/g, '');
    if (!/^\d{6,16}$/.test(phone)) return null;
    return { phone, label: String(row?.name ?? '').trim() || (await youWord(userId)) };
  };
}

export interface TextMentionOptions {
  /**
   * La cuenta misma (lib/wa-contacts.ts mentionSelf): una mención a su
   * teléfono, o a un lid de ese teléfono, va con esta etiqueta ("Vos" o el
   * nombre de la línea), como en la burbuja. Se pide una vez por cuenta.
   */
  self?: (accountId: string) => Promise<{ phone: string; label: string } | null>;
  /**
   * Cómo se muestra una mención que no se sabe de quién es ("alguien"): el
   * texto, o cómo conseguirlo (solo se pide si hace falta). Sin esto, esos
   * "@<dígitos>" quedan como están.
   */
  someone?: string | (() => Promise<string>);
  /**
   * Nombres que la app sabe por teléfono además de la libreta (Inbox: el título del chat 1:1 con ese teléfono),
   * para los que la libreta conoce sin nombre. Un lid con su teléfono gemelo sale con ese nombre, como en la
   * burbuja (lib/wa-lid-members.ts), en lugar del teléfono. Se pide una vez por cuenta y solo si hace falta.
   */
  phoneNames?: (accountId: string, phones: string[]) => Promise<Map<string, string>>;
  /**
   * Cómo se escribe el teléfono cuando no hay nombre (por defecto "+<teléfono>").
   * `id`: los dígitos del texto (el mismo teléfono, o un lid). Si devuelve '',
   * la mención queda como una que no se sabe de quién es.
   */
  phone?: (phone: string, id: string) => string;
}

/**
 * Textos (vista previa de la lista, avisos, fragmentos de búsqueda, lo que
 * lee el asistente, el export) con "@<dígitos>" reemplazado por "@Nombre" (o
 * "@+teléfono" si solo se sabe el teléfono), con la libreta de la cuenta de
 * cada texto. `mentions`: la lista guardada de mencionados del mensaje, si se
 * tiene. Una consulta por cuenta.
 */
export async function resolveTextMentions(
  app: WaApp,
  items: Array<{ accountId: string; text: string; mentions?: unknown }>,
  opts: TextMentionOptions = {},
): Promise<string[]> {
  const out = items.map((it) => it.text);
  const asItem = (i: number) => ({ body: items[i].text, mentions: items[i].mentions });
  const byAccount = new Map<string, number[]>();
  items.forEach((it, i) => {
    if (it.accountId && it.text && it.text.includes('@') && mentionCandidates([asItem(i)]).length) byAccount.set(it.accountId, [...(byAccount.get(it.accountId) ?? []), i]);
  });
  let someone: string | undefined;
  for (const [accountId, idx] of byAccount) {
    const list = idx.map(asItem);
    const digits = mentionCandidates(list, 2000);
    const rows = await lookupContacts({ app, accountId }, digits).catch(() => new Map<string, ContactRow>());
    const phoneLabel = (phone: string, id: string) => (opts.phone ? opts.phone(phone, id) : `+${phone}`);
    // Lo que sabe la libreta vale para toda la cuenta; la lista guardada de mencionados, solo para su mensaje.
    const labels = new Map<string, string>();
    const me = opts.self ? await opts.self(accountId).catch(() => null) : null;
    const unnamed = opts.phoneNames ? [...new Set(digits.map((d) => rows.get(d)).filter((r) => r?.phone && !displayName(r)).map((r) => r!.phone))] : [];
    const byPhone = unnamed.length ? await opts.phoneNames!(accountId, unnamed).catch(() => new Map<string, string>()) : new Map<string, string>();
    for (const d of digits) {
      const r = rows.get(d);
      const label = me && (d === me.phone || r?.phone === me.phone) ? me.label : displayName(r) || (r?.phone ? byPhone.get(r.phone) || phoneLabel(r.phone, d) : '');
      if (label) labels.set(d, label);
    }
    for (const i of idx) {
      const item = asItem(i);
      const phones = [...explicitPhones([item])].filter((d) => !labels.has(d));
      const hidden = opts.someone ? hiddenMentions(item).filter((d) => !labels.has(d)) : [];
      if (!labels.size && !phones.length && !hidden.length) continue;
      const own = phones.length || hidden.length ? new Map(labels) : labels;
      for (const d of phones) {
        const label = phoneLabel(d, d);
        if (label) own.set(d, label);
      }
      if (hidden.length) {
        someone ??= typeof opts.someone === 'function' ? await opts.someone().catch(() => mentionSomeone('en')) : opts.someone;
        for (const d of hidden) own.set(d, someone ?? mentionSomeone('en'));
      }
      out[i] = replaceMentions(items[i].text, own);
    }
  }
  return out;
}

/** Borra la libreta de una cuenta (al borrar la cuenta de Inbox o el número de Lines). */
export async function forgetContacts(app: WaApp, accountId: string): Promise<void> {
  const db = getDb();
  // Las fotos guardadas de la libreta se borran con ella.
  const pics = (await db
    .prepare("SELECT picture FROM wa_contacts WHERE app = ? AND account_id = ? AND picture <> '' AND picture NOT LIKE 'data:%'")
    .all(app, accountId)
    .catch(() => [])) as Array<{ picture: string }>;
  if (pics.length) {
    const { deleteUploads } = await import('./uploads');
    await deleteUploads(pics.map((r) => r.picture)).catch(() => null);
  }
  await db.prepare('DELETE FROM wa_contacts WHERE app = ? AND account_id = ?').run(app, accountId);
  await db.prepare('DELETE FROM wa_contact_sync WHERE app = ? AND account_id = ?').run(app, accountId);
}

/**
 * Lo que un mensaje enseña sobre quien lo manda y el chat: nombre de perfil,
 * teléfono y lid. Los propios no (el pushName es el nuestro).
 */
export function contactsFromMessage(e: { fromMe: boolean; isGroup: boolean; chatId: string; senderPhone: string; senderName: string; senderLid?: string; chatLid?: string; history?: boolean }): ContactInput[] {
  const out: ContactInput[] = [];
  // El par lid ↔ teléfono del chat 1:1 vale también en lo que mando yo (Evolution lo trae en remoteJidAlt): sin él,
  // el chat de quien solo me respondió por lid quedaba aparte del de su teléfono.
  const chatPhone = /@lid$/i.test(e.chatId) ? '' : cleanPhone(e.chatId.replace(/@.*/, ''));
  if (!e.isGroup && e.chatLid && chatPhone && cleanLid(e.chatLid)) out.push({ phone: chatPhone, lid: cleanLid(e.chatLid) });
  if (e.fromMe) return out;
  const phone = cleanPhone(e.senderPhone);
  const lid = cleanLid(e.senderLid);
  // El nombre de un mensaje del historial no pisa el que ya se conoce (pushIfEmpty).
  if (phone || lid) out.push({ ...(phone ? { phone } : {}), ...(lid ? { lid } : {}), ...(cleanName(e.senderName) ? { push: cleanName(e.senderName), ...(e.history ? { pushIfEmpty: true } : {}) } : {}) });
  return out;
}

/**
 * Eventos de un chat 1:1 que llegó con el lid (sin el teléfono al lado): si la
 * libreta ya sabe el teléfono, el evento pasa al chat del teléfono. Así el
 * mismo contacto no abre un chat por lid además del suyo (el que tiene cuando
 * el mensaje llega con el teléfono, o desde el historial). El lid queda en
 * chatLid (y, si manda la otra persona, en senderLid con su teléfono).
 */
export async function resolveLidChats<E extends { type: string }>(scope: Pick<ContactScope, 'app' | 'accountId'>, events: E[]): Promise<E[]> {
  const cache = new Map<string, string>();
  const out: E[] = [];
  for (const e of events) {
    const m = e as unknown as { type: string; chatId?: string; isGroup?: boolean; fromMe?: boolean; senderPhone?: string; senderLid?: string; chatLid?: string };
    const lid = typeof m.chatId === 'string' && /@lid$/i.test(m.chatId) && !m.isGroup ? cleanLid(m.chatId) : '';
    if (!lid) {
      out.push(e);
      continue;
    }
    if (!cache.has(lid)) cache.set(lid, await phoneForLid(scope, lid).catch(() => ''));
    const phone = cache.get(lid) ?? '';
    if (!phone) {
      out.push(e);
      continue;
    }
    const next = { ...m, chatId: `${phone}@s.whatsapp.net` } as typeof m;
    if (m.type === 'message') {
      next.chatLid = m.chatLid || lid;
      if (!m.fromMe && !m.senderPhone) next.senderPhone = phone;
    }
    out.push(next as unknown as E);
  }
  return out;
}

/** Los pares lid ↔ teléfono que enseña una tanda (para juntar los chats de la misma persona). */
export function lidPhonePairs(items: ContactInput[]): Array<{ lid: string; phone: string }> {
  const out: Array<{ lid: string; phone: string }> = [];
  for (const it of mergeInputs(items)) if (it.lid && it.phone) out.push({ lid: it.lid, phone: it.phone });
  return out;
}
