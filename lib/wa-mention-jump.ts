/**
 * El botón "@" de una conversación de grupo, como WhatsApp: cuando entre lo sin leer hay mensajes que te mencionan o
 * responden a uno tuyo, un "@" arriba del botón para ir al final lleva a cada uno, del más viejo al más nuevo. Lo usan
 * Lines (components/groups/ChatThread.tsx) e Inbox (components/inbox/wa/WaConversation.tsx), con
 * components/groups/wa/MentionJump.tsx. Sin servidor: se mira lo que ya trae cada mensaje (las menciones guardadas, el
 * texto y a quién resolvió el servidor cada "@<dígitos>"). Vale en el navegador.
 */
import { mentionCandidates } from './wa-mentions';

/** Lo que hace falta de un mensaje para saber si te menciona. */
export interface MentionSource {
  body: string;
  /** Las menciones guardadas (meta.mentions: teléfono o "<dígitos>@lid"). */
  mentions?: unknown;
  /** A quién es cada "@<dígitos>" (lo arma el servidor por página de mensajes). */
  mentionNames?: Record<string, { phone?: string; self?: boolean }> | null;
}

const digitsOf = (s: string | null | undefined) => (s ?? '').replace(/\D/g, '');

/**
 * ¿El mensaje menciona a la cuenta? `myPhone`: el teléfono de la línea (Lines) o de la cuenta de WhatsApp (Inbox).
 * Cuenta la mención por teléfono, la que va por lid cuando el servidor la resolvió a ese teléfono y la que el servidor
 * marcó como de la línea (`self`, Lines: lib/groups-wa-names.ts). Un teléfono enmascarado (quien lee tiene los
 * teléfonos ocultos) no se compara.
 */
export function mentionsAccount(m: MentionSource, myPhone: string | null | undefined): boolean {
  if (!m.body) return false;
  // Un teléfono enmascarado ("+54 9 11 •••• 0001") trae otros caracteres: no es el teléfono.
  const me = myPhone && !/[^\d\s()+.-]/.test(myPhone) ? digitsOf(myPhone) : '';
  const usable = /^\d{6,16}$/.test(me);
  return mentionCandidates([{ body: m.body, mentions: m.mentions }]).some(
    (d) => m.mentionNames?.[d]?.self === true || (usable && (d === me || digitsOf(m.mentionNames?.[d]?.phone) === me)),
  );
}

/**
 * Las menciones sin leer al abrir el chat: los mensajes desde el separador de lo sin leer (`fromId`, incluido) para los
 * que `isMention` dice que sí, en el orden de la conversación. Sin separador (o si ya no está cargado), ninguna.
 */
export function unreadMentionIds<M extends { id: string }>(messages: readonly M[], fromId: string | null | undefined, isMention: (m: M) => boolean): string[] {
  if (!fromId) return [];
  const at = messages.findIndex((m) => m.id === fromId);
  if (at < 0) return [];
  const out: string[] = [];
  for (let i = at; i < messages.length; i++) if (isMention(messages[i])) out.push(messages[i].id);
  return out;
}

/** Suma ids a la lista pendiente sin repetir y respetando el orden de la conversación (`order`: los ids cargados). */
export function addPending(pending: readonly string[], ids: readonly string[], order: readonly string[]): string[] {
  const set = new Set([...pending, ...ids]);
  if (set.size === pending.length) return pending as string[];
  const pos = new Map(order.map((id, i) => [id, i]));
  return [...set].sort((a, b) => (pos.get(a) ?? Number.MAX_SAFE_INTEGER) - (pos.get(b) ?? Number.MAX_SAFE_INTEGER));
}
