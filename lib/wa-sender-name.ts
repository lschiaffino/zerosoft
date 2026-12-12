/**
 * El nombre de quien escribió en un grupo, como WhatsApp Web: el agendado (la
 * libreta del número, o el que se le puso a su chat 1:1) tal cual; si no hay,
 * el de perfil con el que escribió, marcado para mostrarlo con "~" adelante
 * (como ya lo hacen las reacciones y la info del mensaje, lib/wa-reactions.ts).
 * Lo usan Lines (components/groups/ChatThread.tsx) e Inbox
 * (components/inbox/wa/WaConversation.tsx). Sin imports: corre en el cliente.
 *
 * `member`: lo que se sabe de la persona en el grupo (Lines: MemberDto;
 * Inbox: los participantes). Sin eso no se sabe si está agendada y no se
 * marca nada.
 */
export function groupSenderName(member: { name: string; pushName?: boolean } | undefined, sentAs: string): { name: string; push: boolean } {
  const saved = member && !member.pushName ? member.name.trim() : '';
  if (saved) return { name: saved, push: false };
  const name = sentAs.trim() || (member?.name.trim() ?? '');
  // Un número no es un nombre de perfil: se muestra sin "~".
  return { name, push: !!member && !!name && !/^\+?[\d\s().•-]{5,}$/.test(name) };
}
