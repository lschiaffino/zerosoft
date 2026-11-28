import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-11-28-wa-read-more',
  date: '2026-11-28',
  title: {
    en: 'Lines and Inbox: Read more on long messages',
    es: 'Lines e Inbox: Leer más en los mensajes largos',
    pt: 'Lines e Inbox: Ler mais nas mensagens longas',
  },
  items: [
    {
      product: 'groups',
      en: 'Like WhatsApp Web, a very long message (more than about 1,100 characters or 24 lines) shows cut with Read more, so it no longer fills the whole chat. One click opens it. A search result, a quote or a pin that takes you to the message opens it too.',
      es: 'Como en WhatsApp Web, un mensaje muy largo (más de unos 1.100 caracteres o 24 renglones) se ve cortado con Leer más y ya no ocupa todo el chat. Un clic lo abre. Una búsqueda, una cita o un fijado que lleva al mensaje también lo abre.',
      pt: 'Como no WhatsApp Web, uma mensagem muito longa (mais de uns 1.100 caracteres ou 24 linhas) aparece cortada com Ler mais e não ocupa mais a conversa toda. Um clique abre. Uma pesquisa, uma citação ou uma fixada que leva até a mensagem também abre.',
    },
    {
      product: 'inbox',
      en: 'The same Read more in your WhatsApp chats in Inbox.',
      es: 'El mismo Leer más en tus chats de WhatsApp en Inbox.',
      pt: 'O mesmo Ler mais nas suas conversas de WhatsApp no Inbox.',
    },
  ],
} satisfies ChangelogEntry;
