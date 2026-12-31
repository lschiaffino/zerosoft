import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-28-1844-wa-system-notices',
  date: '2026-12-28',
  title: {
    en: 'Inbox and Lines: WhatsApp system notices in the chat',
    es: 'Inbox y Lines: los avisos de sistema de WhatsApp en el chat',
    pt: 'Inbox e Lines: os avisos de sistema do WhatsApp na conversa',
  },
  items: [
    {
      product: 'inbox',
      en: 'Chats now show the notices WhatsApp shows, centered with an icon: disappearing messages turned on or off, your security code with someone changed, missed calls, a group invite link reset, admin approval to join, who can add members, someone changed their number, a message pinned or kept, a removed group icon and business account notices. They use the names you already see in the chat, never count as unread and cannot be replied to. In a group you can change, "Change timer" opens the disappearing messages setting.',
      es: 'Los chats ahora muestran los avisos que muestra WhatsApp, centrados y con un ícono: mensajes temporales activados o desactivados, cambió tu código de seguridad con alguien, llamadas perdidas, link de invitación del grupo restablecido, aprobación de admins para unirse, quién puede agregar participantes, alguien cambió de número, un mensaje fijado o guardado, la foto del grupo sacada y los avisos de cuentas de empresa. Usan los nombres que ya ves en el chat, nunca cuentan como no leídos y no se pueden responder. En un grupo que podés cambiar, "Cambiar duración" abre el ajuste de mensajes temporales.',
      pt: 'As conversas agora mostram os avisos que o WhatsApp mostra, centralizados e com um ícone: mensagens temporárias ativadas ou desativadas, seu código de segurança com alguém mudou, ligações perdidas, link de convite do grupo redefinido, aprovação de admins para entrar, quem pode adicionar participantes, alguém mudou de número, uma mensagem fixada ou guardada, a foto do grupo removida e os avisos de contas comerciais. Usam os nomes que você já vê na conversa, nunca contam como não lidas e não podem ser respondidos. Em um grupo que você pode mudar, "Mudar duração" abre a configuração de mensagens temporárias.',
    },
    {
      product: 'groups',
      en: 'Lines shows the same WhatsApp notices in each chat, including the ones that come with the history when a line is linked.',
      es: 'Lines muestra los mismos avisos de WhatsApp en cada chat, también los que llegan con el historial al vincular una línea.',
      pt: 'O Lines mostra os mesmos avisos do WhatsApp em cada conversa, também os que chegam com o histórico ao vincular uma linha.',
    },
  ],
} satisfies ChangelogEntry;
