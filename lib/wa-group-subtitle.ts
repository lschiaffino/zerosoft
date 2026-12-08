/**
 * La línea debajo del nombre de un grupo, como WhatsApp Web: los nombres de
 * los miembros separados por coma (primero los que tienen nombre, después los
 * teléfonos) y "Vos" al final, nunca el número propio. La usan Lines
 * (components/groups/ChatThread.tsx) e Inbox (components/inbox/wa/WaConversation.tsx).
 */

export interface SubtitleMember {
  /** Nombre guardado o de perfil ('' si no hay). */
  name: string;
  /** Teléfono ya formateado para mostrar ('' si la persona no puede ver números). */
  phone: string;
  /** Es la cuenta conectada (la línea o el WhatsApp de la persona). */
  me?: boolean;
}

/** Cuántos nombres entran antes de cortar con "…" (WhatsApp corta por ancho; acá alcanza con un tope). */
export const GROUP_SUBTITLE_MAX = 12;

/**
 * `you`: "Vos" / "You" / "Você". `total`: cuántos miembros tiene el grupo, si
 * se sabe (puede ser más que la lista cargada): con más de los que se
 * muestran, termina en "…". '' si no hay a quién nombrar.
 */
export function groupSubtitle(members: SubtitleMember[], you: string, total = 0, max = GROUP_SUBTITLE_MAX): string {
  const hasMe = members.some((m) => m.me);
  const others = members
    .filter((m) => !m.me)
    .map((m, i) => ({ label: m.name.trim() || m.phone.trim(), named: Boolean(m.name.trim()), i }))
    .filter((m) => m.label)
    // Estable: primero los que tienen nombre, en el orden en que vinieron.
    .sort((a, b) => Number(b.named) - Number(a.named) || a.i - b.i)
    .slice(0, Math.max(0, hasMe ? max - 1 : max))
    .map((m) => m.label);
  const list = hasMe ? [...others, you] : others;
  if (!list.length) return '';
  const known = members.filter((m) => !m.me).length + (hasMe ? 1 : 0);
  const more = Math.max(total, known) > list.length;
  return `${list.join(', ')}${more ? '…' : ''}`;
}

/** Un mensaje de un grupo, lo justo para saber quién lo escribió. */
export interface SenderMessage {
  fromMe: boolean;
  /** Teléfono (dígitos) o lid de quien lo mandó. */
  senderHandle: string;
  senderName: string;
}

/**
 * Los miembros que se conocen por haber escrito, para la línea de abajo del nombre cuando todavía no llegó la lista
 * de miembros del grupo (Lines los suma al recibir; Inbox espera la lista de WhatsApp). Sin repetir, del más reciente
 * al más viejo, con "Vos" si la cuenta escribió. Un handle sin forma de teléfono (un lid) no se muestra como número.
 * `names`: nombres conocidos por teléfono o lid; `phoneLabel`: el teléfono con formato.
 */
export function sendersAsMembers(messages: ReadonlyArray<SenderMessage>, names: ReadonlyMap<string, string>, phoneLabel: (digits: string) => string): SubtitleMember[] {
  const out: SubtitleMember[] = [];
  const seen = new Set<string>();
  let me = false;
  for (let i = messages.length - 1; i >= 0; i--) {
    const m = messages[i];
    if (m.fromMe) {
      me = true;
      continue;
    }
    const handle = (m.senderHandle ?? '').trim();
    const key = handle || (m.senderName ?? '').trim();
    if (!key || seen.has(key)) continue;
    seen.add(key);
    const name = (names.get(handle) || m.senderName || '').trim();
    const phone = /^\d{6,15}$/.test(handle) ? phoneLabel(handle) : '';
    if (name || phone) out.push({ name, phone });
  }
  if (me) out.push({ name: '', phone: '', me: true });
  return out;
}
