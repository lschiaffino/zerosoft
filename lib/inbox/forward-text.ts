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

/** Quién mandó el original, como lo muestra el bloque reenviado. */
function forwardFrom(src: ForwardSource): string {
  return src.fromMe ? src.own : src.senderName && src.senderHandle && src.senderName !== src.senderHandle ? `${src.senderName} <${src.senderHandle}>` : src.senderHandle || src.senderName;
}

/** Los renglones del encabezado reenviado: "Forwarded message", De, Fecha, Asunto, Para y Cc, como lo arma Gmail. */
export function forwardHeaderLines(src: ForwardSource): string[] {
  const when = new Date(src.sentAt);
  return [
    '---------- Forwarded message ---------',
    `From: ${forwardFrom(src)}`,
    `Date: ${Number.isNaN(when.getTime()) ? src.sentAt : when.toUTCString()}`,
    `Subject: ${src.subject}`,
    ...(src.emailTo ? [`To: ${src.emailTo}`] : []),
    ...(src.emailCc ? [`Cc: ${src.emailCc}`] : []),
  ];
}

/** El bloque del original en texto: el encabezado y su texto. Puro. */
export function forwardBlock(src: ForwardSource): string {
  return `${forwardHeaderLines(src).join('\n')}\n\n${src.body.trim()}`;
}

/** La nota, el bloque del original y su texto, como lo arma Gmail. Puro. */
export function forwardText(note: string, src: ForwardSource): string {
  const top = note.trim();
  return `${top ? `${top}\n\n` : ''}${forwardBlock(src)}`;
}

const escapeHtml = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

/**
 * El bloque del original en HTML: el encabezado (escapado) y el cuerpo, que es el HTML del original ya limpio
 * (lib/inbox/email-html.ts forwardableHtml) o, si no tiene, su texto escapado. Puro.
 */
export function forwardBlockHtml(src: ForwardSource, originalHtml: string): string {
  const head = forwardHeaderLines(src).map(escapeHtml).join('<br>');
  const body = originalHtml.trim() ? originalHtml : `<div style="white-space:pre-wrap">${escapeHtml(src.body.trim())}</div>`;
  return `<div class="zs_forward"><div style="font-family:Arial,Helvetica,sans-serif;font-size:14px;color:#555">${head}</div><br>${body}</div>`;
}
