import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-16-2229-chat-jump-to-date',
  date: '2026-12-16',
  title: {
    en: 'Lines and Inbox: go to a date in a chat',
    es: 'Lines e Inbox: ir a una fecha en un chat',
    pt: 'Lines e Inbox: ir para uma data numa conversa',
  },
  items: [
    {
      product: 'groups',
      en: 'Search messages in a chat has a calendar next to the field, like WhatsApp Web: pick a day and Go takes you to the first message of that day, loading older messages if needed. A day with no messages says so.',
      es: 'Buscar mensajes en un chat tiene un calendario al lado del campo, como WhatsApp Web: elegí un día e Ir te lleva al primer mensaje de ese día, trayendo los anteriores si hace falta. Un día sin mensajes lo dice.',
      pt: 'Buscar mensagens numa conversa tem um calendário ao lado do campo, como no WhatsApp Web: escolha um dia e Ir leva à primeira mensagem desse dia, trazendo as anteriores se for preciso. Um dia sem mensagens avisa.',
    },
    {
      product: 'inbox',
      en: 'The same calendar in the search of a WhatsApp chat in Inbox.',
      es: 'El mismo calendario en la búsqueda de un chat de WhatsApp en Inbox.',
      pt: 'O mesmo calendário na busca de uma conversa do WhatsApp no Inbox.',
    },
  ],
} satisfies ChangelogEntry;
