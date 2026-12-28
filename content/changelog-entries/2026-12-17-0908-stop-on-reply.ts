import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-17-0908-stop-on-reply',
  date: '2026-12-17',
  title: {
    en: 'Inbox and Lines: cancel a scheduled message if they reply',
    es: 'Inbox y Lines: cancelar un mensaje programado si responden',
    pt: 'Inbox e Lines: cancelar uma mensagem agendada se responderem',
  },
  items: [
    {
      product: 'inbox',
      en: 'Like sequences in Front: when you schedule one or several messages, turn on Cancel if they reply. If the other person writes before a message goes out, that message and the ones after it are not sent, and they leave the scheduled list. The option shows on the scheduled message and you can change it when you edit it. Send now still sends.',
      es: 'Como las secuencias de Front: al programar uno o varios mensajes, activá Cancelar si responde. Si la otra persona escribe antes de que salga un mensaje, ese y los siguientes no salen y dejan la lista de programados. La opción se ve en el programado y se cambia al editarlo. Enviar ya lo manda igual.',
      pt: 'Como as sequências do Front: ao agendar uma ou várias mensagens, ative Cancelar se responder. Se a outra pessoa escrever antes de uma mensagem sair, ela e as seguintes não saem e deixam a lista de agendadas. A opção aparece na mensagem agendada e muda ao editá-la. Enviar já envia mesmo assim.',
    },
    {
      product: 'groups',
      en: 'Each scheduled message in a chat, and in the list of all scheduled messages, has a Cancel if they reply box. A chat that writes after you scheduled it does not get the message; when it goes to several chats, the others still get it. In a group, any member counts.',
      es: 'Cada mensaje programado de un chat, y de la lista de todos los programados, tiene la casilla Cancelar si responde. A un chat que escribe después de que lo programaste no le sale; si va a varios chats, a los demás sí. En un grupo cuenta cualquier miembro.',
      pt: 'Cada mensagem agendada de uma conversa, e da lista de todas as agendadas, tem a caixa Cancelar se responder. Uma conversa que escreve depois que você agendou não recebe a mensagem; se ela vai para várias conversas, as outras recebem. Num grupo, vale qualquer membro.',
    },
  ],
} satisfies ChangelogEntry;
