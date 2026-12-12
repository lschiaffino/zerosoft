/**
 * Inbox: la línea "Para / Cc" de un correo. Los encabezados vienen como "Ana Pérez <ana@x.com>, bo@y.com":
 * se muestra el nombre si lo hay y si no la dirección.
 */
export interface Recipient {
  name: string;
  email: string;
}

/** Separa por comas que no estén entre comillas ni entre <>. */
function splitList(header: string): string[] {
  const out: string[] = [];
  let cur = '';
  let quoted = false;
  let angle = false;
  for (const ch of header) {
    if (ch === '"') quoted = !quoted;
    else if (!quoted && ch === '<') angle = true;
    else if (!quoted && ch === '>') angle = false;
    if (ch === ',' && !quoted && !angle) {
      out.push(cur);
      cur = '';
    } else cur += ch;
  }
  out.push(cur);
  return out.map((x) => x.trim()).filter(Boolean);
}

export function parseRecipients(header: string): Recipient[] {
  return splitList(header || '')
    .map((part) => {
      const m = part.match(/<([^>]*)>/);
      const email = (m ? m[1] : part).trim();
      const name = (m ? part.replace(/<[^>]*>/, '') : '').replace(/["']/g, '').trim();
      return { name: name && name !== email ? name : '', email };
    })
    .filter((r) => r.email.includes('@'));
}

/** Para mostrar: el nombre, o la dirección si no hay. */
export function recipientLabel(r: Recipient): string {
  return r.name || r.email;
}

/**
 * Qué mostrar bajo el remitente. Con una sola persona en Para y nadie en copia no hay nada que aclarar (queda sin línea);
 * con más gente, o con copia, sí.
 */
export function recipientLine(to: string, cc: string, bcc = ''): { to: Recipient[]; cc: Recipient[]; bcc: Recipient[] } | null {
  const toList = parseRecipients(to);
  const ccList = parseRecipients(cc);
  // La copia oculta solo llega en un correo mío (lib/inbox/core.ts): con ella la línea se muestra siempre.
  const bccList = parseRecipients(bcc);
  if (!ccList.length && !bccList.length && toList.length < 2) return null;
  return { to: toList, cc: ccList, bcc: bccList };
}
