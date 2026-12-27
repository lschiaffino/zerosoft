/**
 * CRM — detección de rebotes. Cuando un email de una secuencia no se puede
 * entregar, el servidor del destinatario (o el nuestro) devuelve un aviso
 * "Delivery Status Notification" desde MAILER-DAEMON. Ese aviso no viene de
 * ningún contacto, así que el sync lo descartaba y la secuencia seguía
 * escribiéndole a una dirección que no existe. parseBounce reconoce el aviso y
 * devuelve la dirección que falló; el sync saca a ese contacto de sus
 * secuencias con el motivo 'bounced'. Solo rebotes definitivos: un aviso de
 * demora (4.x.x) no saca a nadie. Puro, sin acceso a la base.
 */

export interface BounceCandidate {
  from: string;
  subject: string;
  text: string;
}

const DAEMON = /(^|[<\s])(mailer-daemon|postmaster)@/i;
const SUBJECT =
  /undeliverable|delivery status notification|mail delivery (failed|subsystem)|returned mail|failure notice|delivery has failed|no se pudo entregar|mensagem n[ãa]o entregue/i;
const DELAY = /\(delay\)|delivery incomplete|will keep trying|temporary|demora|atraso/i;
const EMAIL = /[a-z0-9._%+'-]+@[a-z0-9.-]+\.[a-z]{2,}/gi;

/** Dirección que rebotó, o null si el mensaje no es un rebote definitivo. */
export function parseBounce(msg: BounceCandidate): string | null {
  if (!DAEMON.test(msg.from) && !SUBJECT.test(msg.subject)) return null;
  if (!DAEMON.test(msg.from)) return null;
  if (DELAY.test(msg.subject)) return null;
  const status = /^\s*status:\s*([245])\.\d+\.\d+/im.exec(msg.text);
  if (status && status[1] !== '5') return null;
  const labelled =
    /^\s*(?:x-failed-recipients|final-recipient)\s*:\s*(?:rfc822;\s*)?<?([^\s<>,;]+@[^\s<>,;]+)/im.exec(msg.text);
  if (labelled) return labelled[1].toLowerCase();
  const found = (msg.text.match(EMAIL) ?? []).map((e) => e.toLowerCase()).find((e) => !/^(mailer-daemon|postmaster)@/.test(e));
  return found ?? null;
}
