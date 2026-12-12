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

/** La nota, el bloque del original y su texto, como lo arma Gmail. Puro. */
export function forwardText(note: string, src: ForwardSource): string {
  const from = src.fromMe ? src.own : src.senderName && src.senderHandle && src.senderName !== src.senderHandle ? `${src.senderName} <${src.senderHandle}>` : src.senderHandle || src.senderName;
  const when = new Date(src.sentAt);
  const head = [
    '---------- Forwarded message ---------',
    `From: ${from}`,
    `Date: ${Number.isNaN(when.getTime()) ? src.sentAt : when.toUTCString()}`,
    `Subject: ${src.subject}`,
    ...(src.emailTo ? [`To: ${src.emailTo}`] : []),
    ...(src.emailCc ? [`Cc: ${src.emailCc}`] : []),
  ];
  const top = note.trim();
  return `${top ? `${top}\n\n` : ''}${head.join('\n')}\n\n${src.body.trim()}`;
}
