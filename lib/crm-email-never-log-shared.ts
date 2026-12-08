/**
 * Regla pura (sirve en el cliente). CRM: lista "Nunca registrar" del workspace, como la de HubSpot (Settings ›
 * Objects › Activities › Email logging › Never log). Direcciones y dominios
 * cuyos emails no se registran en el CRM: ni el sync de Gmail/Outlook ni la
 * extensión de Gmail ("Registrar" y "Registrar y trackear") los guardan.
 *
 * La regla (como HubSpot): una dirección de la lista se saca de los
 * participantes, así el email no queda en el timeline de ese contacto; si
 * quedan otros contactos, se registra solo para ellos. Un email recibido de
 * un remitente de la lista no se registra. Los emails que se envían desde el
 * CRM (la ficha, las secuencias) se registran siempre: quien los manda eligió
 * al contacto.
 *
 * Una entrada es una dirección (ana@cliente.com) o un dominio (cliente.com,
 * también escrito @cliente.com o *@cliente.com). El dominio cubre ese dominio
 * exacto, no sus subdominios.
 */
export const NEVER_LOG_MAX = 500;

const ADDRESS = /^[^\s@,;<>"]+@([a-z0-9-]+\.)+[a-z0-9-]{2,}$/;
const DOMAIN = /^([a-z0-9](?:[a-z0-9-]*[a-z0-9])?\.)+[a-z0-9-]{2,}$/;

/** Una entrada normalizada (dirección o dominio en minúsculas) o null si no es válida. */
export function parseNeverLogEntry(raw: string): string | null {
  let s = raw.trim().toLowerCase();
  if (!s) return null;
  if (s.startsWith('*@')) s = s.slice(2);
  else if (s.startsWith('@')) s = s.slice(1);
  if (s.length > 254) return null;
  if (s.includes('@')) return ADDRESS.test(s) ? s : null;
  return DOMAIN.test(s) ? s : null;
}

/** Lista limpia (sin repetidos, en orden) y las entradas que no se entendieron. */
export function normalizeNeverLog(raw: string[]): { entries: string[]; invalid: string[] } {
  const entries: string[] = [];
  const invalid: string[] = [];
  const seen = new Set<string>();
  for (const line of raw) {
    if (!line.trim()) continue;
    const e = parseNeverLogEntry(line);
    if (!e) {
      invalid.push(line.trim());
      continue;
    }
    if (seen.has(e)) continue;
    seen.add(e);
    entries.push(e);
  }
  return { entries, invalid };
}

/** True si la dirección está en la lista (por dirección o por su dominio). */
export function isNeverLogged(email: string, entries: readonly string[]): boolean {
  if (!entries.length) return false;
  const addr = email.trim().toLowerCase();
  const at = addr.lastIndexOf('@');
  if (at < 0) return false;
  const domain = addr.slice(at + 1);
  return entries.some((e) => (e.includes('@') ? e === addr : e === domain));
}

/**
 * La regla en un solo lugar. `participants` son las direcciones externas (sin
 * el buzón propio). Devuelve las que se pueden registrar, o null si el email
 * no se registra (remitente de la lista en un recibido, o nadie queda).
 */
export function neverLogFilter(
  msg: { from: string | null | undefined; outbound: boolean; participants: readonly string[] },
  entries: readonly string[],
): string[] | null {
  if (!entries.length) return [...msg.participants];
  if (!msg.outbound && msg.from && isNeverLogged(msg.from, entries)) return null;
  const keep = msg.participants.filter((p) => !isNeverLogged(p, entries));
  // Sin participantes externos no es cosa de la lista: quien llama decide (sin contacto).
  return keep.length || !msg.participants.length ? keep : null;
}

