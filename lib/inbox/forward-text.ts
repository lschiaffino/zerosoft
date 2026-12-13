/**
 * Inbox, reenviar un correo: el asunto y el texto que sale (la nota y el bloque del original). Puro: lo usan el
 * servidor (lib/inbox/forward.ts) y la pantalla (el asunto que propone el diálogo).
 */

/** Lo que se muestra del original en el bloque reenviado. */
export interface ForwardSource {
  senderName: string;
  senderHandle: string;
  fromMe: boolean;
  own: string;
  sentAt: string;
  subject: string;
  emailTo: string;
  emailCc: string;
  body: string;
}

/** "Fwd: Asunto", sin sumar otro "Fwd:" si ya lo tiene (también "Fw:" y "RV:" de Outlook en español). */
export function forwardSubject(subject: string): string {
  const s = subject.trim();
  if (/^(fwd?|rv|enc):/i.test(s)) return s.slice(0, 300);
  return `Fwd: ${s}`.slice(0, 300);
}

/** Los renglones del bloque "Forwarded message" (De, Fecha, Asunto, Para y Cc del original). */
function forwardHead(src: ForwardSource): string[] {
  const from = src.fromMe ? src.own : src.senderName && src.senderHandle && src.senderName !== src.senderHandle ? `${src.senderName} <${src.senderHandle}>` : src.senderHandle || src.senderName;
  const when = new Date(src.sentAt);
  return [
    '---------- Forwarded message ---------',
    `From: ${from}`,
    `Date: ${Number.isNaN(when.getTime()) ? src.sentAt : when.toUTCString()}`,
    `Subject: ${src.subject}`,
    ...(src.emailTo ? [`To: ${src.emailTo}`] : []),
    ...(src.emailCc ? [`Cc: ${src.emailCc}`] : []),
  ];
}

/** La nota, el bloque del original y su texto, como lo arma Gmail. Puro. */
export function forwardText(note: string, src: ForwardSource): string {
  const top = note.trim();
  return `${top ? `${top}\n\n` : ''}${forwardHead(src).join('\n')}\n\n${src.body.trim()}`;
}

const escapeHtml = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

/**
 * El bloque del original en HTML, como el de Gmail (div.gmail_quote): el encabezado escapado y después `originalHtml`,
 * que ya viene limpio (lib/inbox/email-html.ts forwardableHtml). Puro.
 */
export function forwardHtml(src: ForwardSource, originalHtml: string): string {
  const head = forwardHead(src).map(escapeHtml).join('<br>');
  return `<div class="gmail_quote"><div dir="ltr" style="font-family:Arial,Helvetica,sans-serif;font-size:13px;color:#555">${head}</div><br>${originalHtml}</div>`;
}
