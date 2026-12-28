import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-12-2025-lines-inbox-push-name-tilde',
  date: '2026-12-12',
  title: {
    en: 'Lines and Inbox: "~" before the name of people you have not saved',
    es: 'Lines e Inbox: "~" antes del nombre de quien no tenés agendado',
    pt: 'Lines e Inbox: "~" antes do nome de quem você não salvou',
  },
  items: [
    {
      product: 'groups',
      en: 'In a group, a message from someone who is not in the contacts of the line shows "~" before their profile name, like WhatsApp Web. Someone you saved, or whose one to one chat you renamed, shows that name instead of the one they chose. The member list of the group uses the saved name too.',
      es: 'En un grupo, el mensaje de alguien que no está en los contactos de la línea muestra "~" antes de su nombre de perfil, como WhatsApp Web. A quien tenés agendado, o a quien le pusiste nombre a su chat 1 a 1, se lo ve con ese nombre en lugar del que eligió. La lista de miembros del grupo también usa el nombre agendado.',
      pt: 'Em um grupo, a mensagem de alguém que não está nos contatos da linha mostra "~" antes do nome de perfil, como no WhatsApp Web. Quem você salvou, ou cuja conversa individual você renomeou, aparece com esse nome em vez do que a pessoa escolheu. A lista de membros do grupo também usa o nome salvo.',
    },
    {
      product: 'inbox',
      en: 'The same in the WhatsApp groups of Inbox.',
      es: 'Lo mismo en los grupos de WhatsApp de Inbox.',
      pt: 'O mesmo nos grupos do WhatsApp do Inbox.',
    },
  ],
} satisfies ChangelogEntry;
