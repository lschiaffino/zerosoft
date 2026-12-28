import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-28-0725-clear-chat',
  date: '2026-12-28',
  title: {
    en: 'Lines and Inbox: clear a chat, like WhatsApp',
    es: 'Lines e Inbox: vaciar un chat, como en WhatsApp',
    pt: 'Lines e Inbox: limpar uma conversa, como no WhatsApp',
  },
  items: [
    {
      product: 'groups',
      en: 'Clear chat, in the menu of a chat row, its right click menu and the menu of the open chat, deletes its messages and leaves the chat in the list, read. Keep starred messages is on by default, and team notes stay. It clears the chat for the whole team, so only admins see it, and it goes to the activity log. The phone of the line and the other person keep the messages.',
      es: 'Vaciar chat, en el menú de la fila, el clic derecho y el menú del chat abierto, borra sus mensajes y deja el chat en la lista, leído. Conservar mensajes destacados viene marcado y las notas del equipo se quedan. Lo vacía para todo el equipo, así que lo ven solo los admins, y queda en el registro de actividad. El teléfono de la línea y la otra persona siguen teniendo los mensajes.',
      pt: 'Limpar conversa, no menu da linha, no clique direito e no menu da conversa aberta, apaga as mensagens e deixa a conversa na lista, lida. Manter mensagens favoritas vem marcado e as notas da equipe ficam. Limpa para toda a equipe, então só os admins veem, e fica no registro de atividade. O celular da linha e a outra pessoa continuam com as mensagens.',
    },
    {
      product: 'inbox',
      en: 'Clear chat, in the menu of a WhatsApp chat, its right click menu and More, deletes its messages here and leaves the chat in the inbox, read, with Keep starred messages on by default. Your phone and the other person keep them.',
      es: 'Vaciar chat, en el menú de un chat de WhatsApp, el clic derecho y Más, borra sus mensajes acá y deja el chat en la bandeja, leído, con Conservar mensajes destacados marcado. Tu teléfono y la otra persona los siguen teniendo.',
      pt: 'Limpar conversa, no menu de uma conversa do WhatsApp, no clique direito e em Mais, apaga as mensagens aqui e deixa a conversa na caixa, lida, com Manter mensagens favoritas marcado. O seu celular e a outra pessoa continuam com elas.',
    },
  ],
} satisfies ChangelogEntry;
