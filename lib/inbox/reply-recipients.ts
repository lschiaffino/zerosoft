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

/**
 * Las direcciones de un encabezado ("Ana <ana@x.com>, bo@y.com"), en minúsculas y sin repetir. Una dirección que
 * solo está en el nombre que se muestra ("Ana (ana@viejo.com)" <ana@x.com>, o "bo@y.com via Servicio" <avisos@...>)
 * no cuenta: si la entrada tiene < >, vale lo de adentro.
 */
export function addressList(header: string): string[] {
  const out = new Set<string>();
  // Sin el texto entre comillas ni los comentarios entre paréntesis, las comas y punto y coma que quedan separan entradas.
  const plain = (header || '').replace(/"(?:[^"\\]|\\.)*"?/g, ' ').replace(/\([^()]*\)/g, ' ');
  for (const entry of plain.split(/[,;]/)) {
    const angled = [...entry.matchAll(/<([^<>]*)>/g)].map((m) => m[1]);
    for (const part of angled.length ? angled : [entry]) for (const m of part.matchAll(ADDRESS)) out.add(m[0].toLowerCase());
  }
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

/**
 * Pasar a alguien a copia oculta en la respuesta (como el "Instant Intro" de Superhuman: quien presentó a dos
 * personas sale de Para y Cc y recibe la respuesta sin que los demás la vean). Solo se mueven direcciones que ya
 * estaban en la respuesta; si Para queda vacío, la copia pasa a Para. Devuelve null si no queda nadie visible: un
 * correo necesita alguien en Para.
 */
export function moveToBcc(rcpt: ReplyRecipients, addresses: readonly string[] | undefined): (ReplyRecipients & { bcc: string[] }) | null {
  const wanted = new Set((addresses ?? []).map((a) => a.trim().toLowerCase()).filter(Boolean));
  if (!wanted.size) return { ...rcpt, bcc: [] };
  const bcc = [...rcpt.to, ...rcpt.cc].filter((a) => wanted.has(a));
  let to = rcpt.to.filter((a) => !wanted.has(a));
  let cc = rcpt.cc.filter((a) => !wanted.has(a));
  if (!to.length && cc.length) [to, cc] = [cc, []];
  if (!to.length) return null;
  return { to, cc, bcc };
}

/**
 * El renglón que avisa en el cuerpo ("(Paso a Ana a Cco)"): al elegir a alguien va arriba de todo; al cambiar de
 * persona o volver atrás, se saca el anterior si sigue igual al principio del texto (si la persona lo editó, queda).
 */
export function swapIntroLine(text: string, prev: string, next: string): string {
  let body = text;
  if (prev && body.startsWith(prev)) body = body.slice(prev.length).replace(/^[ \t]*\n(?:[ \t]*\n)?/, '');
  if (!next || body.startsWith(next)) return body;
  return body ? `${next}\n\n${body}` : `${next}\n\n`;
}

/** ¿Responder a todos suma a alguien? Si no, la pantalla no ofrece elegir. */
export function replyAllAddsPeople(last: ReplySource | null | undefined, own: string): boolean {
  const one = replyRecipients(last, own, false);
  const all = replyRecipients(last, own, true);
  return all.to.length + all.cc.length > one.to.length + one.cc.length;
}
