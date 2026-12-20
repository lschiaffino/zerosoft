/**
 * Destinatarios de un email del CRM (Para, CC, CCO): una lista escrita a mano
 * ("ana@acme.com, Bruno <bruno@acme.com>; carla@acme.com") pasa a direcciones
 * limpias, sin repetir. Lo usan el composer (para avisar antes de mandar) y el
 * servidor (para no mandar a algo que no es una dirección).
 */

/** Tope por campo: un 1:1 con copia, no un envío masivo (para eso están las secuencias). */
export const RECIPIENTS_MAX = 20;

const ADDRESS = /^[^\s@<>(),;:"]+@[^\s@<>(),;:"]+\.[^\s@<>(),;:"]{2,}$/;

export interface ParsedRecipients {
  /** Direcciones válidas, en el orden escrito, sin repetir (sin distinguir mayúsculas). */
  list: string[];
  /** Lo que no es una dirección (tal como se escribió, recortado). */
  invalid: string[];
}

export function parseRecipients(raw: string | null | undefined): ParsedRecipients {
  const list: string[] = [];
  const invalid: string[] = [];
  const seen = new Set<string>();
  for (const part of String(raw ?? '').split(/[,;\n]+/)) {
    const token = part.trim();
    if (!token) continue;
    // "Nombre <dirección>": vale la dirección.
    const angle = /<([^<>]*)>\s*$/.exec(token);
    const address = (angle ? angle[1] : token).trim();
    if (!ADDRESS.test(address) || address.length > 320) {
      invalid.push(token.slice(0, 120));
      continue;
    }
    const key = address.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    list.push(address);
  }
  return { list, invalid };
}

/**
 * Para, CC y CCO de un envío: cada dirección una sola vez (gana Para, después
 * CC). Devuelve el primer problema, o las tres listas.
 */
export function resolveRecipients(input: {
  to: string;
  cc?: string | null;
  bcc?: string | null;
}): { ok: true; to: string[]; cc: string[]; bcc: string[] } | { ok: false; error: 'missing_recipient' | 'invalid_recipient' | 'too_many_recipients' } {
  const to = parseRecipients(input.to);
  const cc = parseRecipients(input.cc);
  const bcc = parseRecipients(input.bcc);
  if (to.invalid.length || cc.invalid.length || bcc.invalid.length) return { ok: false, error: 'invalid_recipient' };
  if (!to.list.length) return { ok: false, error: 'missing_recipient' };
  if (to.list.length > RECIPIENTS_MAX || cc.list.length > RECIPIENTS_MAX || bcc.list.length > RECIPIENTS_MAX) return { ok: false, error: 'too_many_recipients' };
  const taken = new Set(to.list.map((a) => a.toLowerCase()));
  const only = (list: string[]) =>
    list.filter((a) => {
      const key = a.toLowerCase();
      if (taken.has(key)) return false;
      taken.add(key);
      return true;
    });
  return { ok: true, to: to.list, cc: only(cc.list), bcc: only(bcc.list) };
}

/**
 * A quién va la respuesta a un hilo, como "Responder a todos": si lo último fue un email recibido, a quien lo
 * mandó, con copia a los demás de ese email (su Para y su CC, sin las direcciones propias, que son las que
 * mandaron algo en el hilo); si lo último lo mandó quien responde, a los mismos destinatarios y copias.
 * Devuelve null si el hilo no da ninguna dirección (queda la del contacto).
 */
export function replyRecipients(
  messages: ReadonlyArray<{ direction: 'in' | 'out'; from: string; to: string; cc: string }>,
): { to: string; cc: string } | null {
  const last = messages[messages.length - 1];
  if (!last) return null;
  if (last.direction === 'out') {
    const to = parseRecipients(last.to).list;
    if (!to.length) return null;
    const taken = new Set(to.map((a) => a.toLowerCase()));
    const cc = parseRecipients(last.cc).list.filter((a) => !taken.has(a.toLowerCase()));
    return { to: to.join(', '), cc: cc.join(', ') };
  }
  const sender = parseRecipients(last.from).list[0];
  if (!sender) return null;
  const mine = new Set(messages.filter((m) => m.direction === 'out').flatMap((m) => parseRecipients(m.from).list.map((a) => a.toLowerCase())));
  const taken = new Set([sender.toLowerCase(), ...mine]);
  // Sin nada mandado en el hilo no se sabe cuál de los "Para" es la casilla propia: solo se conservan las copias.
  const others = [...(mine.size ? parseRecipients(last.to).list : []), ...parseRecipients(last.cc).list];
  const cc: string[] = [];
  for (const a of others) {
    const key = a.toLowerCase();
    if (taken.has(key)) continue;
    taken.add(key);
    cc.push(a);
  }
  return { to: sender, cc: cc.join(', ') };
}
