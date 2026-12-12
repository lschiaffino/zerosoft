/**
 * Inbox: a quién va la respuesta de un correo. Como Superhuman, la respuesta va a todos por defecto (responder a
 * todos): quien escribió el último correo, el resto de Para y los de Cc, sin la propia dirección. "Responder" (solo a
 * quien escribió) queda a un clic. Si el último correo es mío, responder vuelve a los mismos Para (y Cc si es a todos).
 *
 * Puro: lo usan el servidor (Gmail y Outlook, al mandar) y la pantalla (la línea "Para / Cc" sobre el campo).
 */

/** Lo que hace falta del último correo del hilo. */
export interface ReplySource {
  fromMe: boolean;
  senderHandle: string;
  emailTo: string;
  emailCc: string;
}

export interface ReplyRecipients {
  to: string[];
  cc: string[];
}

const ADDRESS = /[A-Za-z0-9._%+'-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g;

/** Las direcciones de un encabezado ("Ana <ana@x.com>, bo@y.com"), en minúsculas y sin repetir. */
export function addressList(header: string): string[] {
  const out = new Set<string>();
  for (const m of (header || '').matchAll(ADDRESS)) out.add(m[0].toLowerCase());
  return [...out];
}

/**
 * Para y Cc de la respuesta. `all` false: solo a quien escribió (o, si el último es mío, a los mismos Para). Sin
 * último correo (un hilo sin mensajes guardados), a `fallback` (la dirección del hilo).
 */
export function replyRecipients(last: ReplySource | null | undefined, own: string, all: boolean, fallback = ''): ReplyRecipients {
  const me = new Set(addressList(own));
  const keep = (list: string[], taken: Set<string>) => list.filter((a) => !me.has(a) && !taken.has(a) && (taken.add(a), true));
  const taken = new Set<string>();
  if (!last) return { to: keep(addressList(fallback), taken), cc: [] };
  let to: string[];
  if (last.fromMe) to = keep(addressList(last.emailTo), taken);
  else to = keep([...addressList(last.senderHandle), ...(all ? addressList(last.emailTo) : [])], taken);
  let cc = all ? keep(addressList(last.emailCc), taken) : [];
  // Un correo que solo tenía copia (o que solo me tenía a mí en Para): la copia pasa a Para.
  if (!to.length && cc.length) [to, cc] = [cc, []];
  if (!to.length) to = keep(addressList(fallback), taken);
  return { to, cc };
}

/** ¿Responder a todos suma a alguien? Si no, la pantalla no ofrece elegir. */
export function replyAllAddsPeople(last: ReplySource | null | undefined, own: string): boolean {
  const one = replyRecipients(last, own, false);
  const all = replyRecipients(last, own, true);
  return all.to.length + all.cc.length > one.to.length + one.cc.length;
}
