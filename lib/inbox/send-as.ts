/**
 * Inbox: desde qué dirección sale una respuesta de correo (como Superhuman con los alias de Gmail). Una cuenta de Gmail
 * puede tener alias "Enviar como" (hola@, ventas@...): se leen al conectarla y una vez por día al sincronizar, se
 * guardan en `inbox_accounts.send_as` y el campo de respuesta ofrece elegir. Por defecto, la dirección a la que llegó
 * el último correo del hilo; si ninguna, la de la cuenta.
 *
 * Puro: lo usan el servidor (al guardar, validar y mandar) y la pantalla (el selector "De" sobre el campo).
 */
import { addressList, type ReplySource } from './reply-recipients';

export interface SendAsAddress {
  email: string;
  /** El nombre con el que sale ("Ventas de Acme"); vacío = el de la cuenta en Gmail. */
  name: string;
}

/** Lo que se guarda en la columna: cuándo se leyó (ISO) y las direcciones, la de la cuenta primero. */
interface Stored {
  at: string;
  list: SendAsAddress[];
}

/** Cada cuánto se vuelven a leer los alias de Gmail. */
export const SEND_AS_REFRESH_MS = 24 * 3_600_000;
/** Tope de direcciones por cuenta (Gmail permite muchas; más no entran en un menú). */
export const SEND_AS_MAX = 30;

const EMAIL = /^[A-Za-z0-9._%+'-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}$/;

function clean(list: unknown): SendAsAddress[] {
  if (!Array.isArray(list)) return [];
  const seen = new Set<string>();
  const out: SendAsAddress[] = [];
  for (const raw of list) {
    const r = raw as Partial<SendAsAddress> | null;
    const email = String(r?.email ?? '').trim().toLowerCase();
    if (!EMAIL.test(email) || email.length > 320 || seen.has(email)) continue;
    seen.add(email);
    out.push({ email, name: String(r?.name ?? '').replace(/[\r\n"<>]/g, ' ').trim().slice(0, 120) });
    if (out.length >= SEND_AS_MAX) break;
  }
  return out;
}

/** La columna → { at, list } (vacío si no se leyó nunca o está rota). */
export function parseSendAs(raw: string | null | undefined): Stored {
  if (!raw) return { at: '', list: [] };
  try {
    const v = JSON.parse(raw) as Partial<Stored> | null;
    return { at: typeof v?.at === 'string' ? v.at : '', list: clean(v?.list) };
  } catch {
    return { at: '', list: [] };
  }
}

/** Lo que se guarda: la dirección de la cuenta primero (siempre está), después los alias. */
export function serializeSendAs(primary: string, list: readonly SendAsAddress[], at: string): string {
  const own = primary.trim().toLowerCase();
  const rest = clean(list);
  const first = rest.find((a) => a.email === own) ?? { email: own, name: '' };
  return JSON.stringify({ at, list: clean([first, ...rest.filter((a) => a.email !== own)]) });
}

/** ¿Toca volver a leer los alias? Nunca leídos, o hace más de un día. */
export function sendAsStale(raw: string | null | undefined, now = Date.now()): boolean {
  const at = Date.parse(parseSendAs(raw).at);
  return !Number.isFinite(at) || now - at > SEND_AS_REFRESH_MS;
}

/**
 * Las direcciones desde las que puede salir una respuesta de la cuenta: la de la cuenta primero. Si no hay alias, solo
 * la de la cuenta (la pantalla no ofrece elegir).
 */
export function sendAsAddresses(account: { address: string; send_as?: string | null }): SendAsAddress[] {
  const own = account.address.trim().toLowerCase();
  const list = parseSendAs(account.send_as).list;
  const first = list.find((a) => a.email === own) ?? { email: own, name: '' };
  return [first, ...list.filter((a) => a.email !== own)];
}

/**
 * La dirección por defecto de la respuesta: la mía a la que llegó el último correo de otra persona (Para y después
 * Cc); si el último es mío, desde la que salió (`lastFrom`). Si ninguna es mía, la de la cuenta.
 */
export function replyFromDefault(last: (ReplySource & { from?: string }) | null | undefined, addresses: readonly SendAsAddress[]): string {
  const own = addresses[0]?.email ?? '';
  if (!last || addresses.length < 2) return own;
  const mine = new Set(addresses.map((a) => a.email));
  if (last.fromMe) {
    const from = (last.from ?? '').trim().toLowerCase();
    return mine.has(from) ? from : own;
  }
  const hit = [...addressList(last.emailTo), ...addressList(last.emailCc)].find((a) => mine.has(a));
  return hit ?? own;
}

/**
 * La dirección pedida, si es de la cuenta; vacía si no se pidió o es la de la cuenta (sale como siempre). null si no
 * es de la cuenta: no se manda.
 */
export function resolveFrom(requested: string | null | undefined, addresses: readonly SendAsAddress[]): SendAsAddress | '' | null {
  const want = (requested ?? '').trim().toLowerCase();
  if (!want || want === addresses[0]?.email) return '';
  return addresses.find((a) => a.email === want) ?? null;
}

/** El encabezado From: "Nombre <dirección>" si el alias tiene nombre. */
export function fromHeader(a: SendAsAddress): string {
  return a.name ? `"${a.name}" <${a.email}>` : a.email;
}
