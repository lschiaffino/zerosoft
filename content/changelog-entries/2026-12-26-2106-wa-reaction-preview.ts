import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-26-2106-wa-reaction-preview',
  date: '2026-12-26',
  title: {
    en: 'Lines and Inbox: the latest reaction shows in the chat list',
    es: 'Lines e Inbox: la última reacción se ve en la lista de chats',
    pt: 'Lines e Inbox: a última reação aparece na lista de conversas',
  },
  items: [
    {
      product: 'groups',
      en: 'Like WhatsApp: when the last thing in a chat is a reaction, its row says so instead of showing the last message ("Ana reacted 👍 to …", "You reacted ❤️ to …"). The chat does not move up and the unread count does not change. Removing the reaction, or a new message, brings back the last message.',
      es: 'Como en WhatsApp: cuando lo último del chat es una reacción, la fila lo dice en lugar de mostrar el último mensaje ("Ana reaccionó con 👍 a …", "Reaccionaste con ❤️ a …"). El chat no sube y los no leídos no cambian. Sacar la reacción, o un mensaje nuevo, vuelven a mostrar el último mensaje.',
      pt: 'Como no WhatsApp: quando a última coisa da conversa é uma reação, a linha diz isso no lugar da última mensagem ("Ana reagiu com 👍 a …", "Você reagiu com ❤️ a …"). A conversa não sobe e as não lidas não mudam. Remover a reação, ou uma mensagem nova, volta a mostrar a última mensagem.',
    },
    {
      product: 'inbox',
      en: 'The same in WhatsApp chats in Inbox.',
      es: 'Lo mismo en los chats de WhatsApp de Inbox.',
      pt: 'O mesmo nas conversas de WhatsApp do Inbox.',
    },
  ],
} satisfies ChangelogEntry;
