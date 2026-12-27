import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-23-2055-lines-menu-outside-click',
  date: '2026-12-23',
  title: {
    en: 'Lines and Inbox: a click outside a menu only closes it',
    es: 'Lines e Inbox: un clic afuera de un menú solo lo cierra',
    pt: 'Lines e Inbox: um clique fora de um menu só o fecha',
  },
  items: [
    {
      product: 'groups',
      en: 'With a menu open in a chat (the message menu, the chat ⋯ or the attach +), a click anywhere else now only closes it, as on WhatsApp Web. Before, the same click could also open what was underneath, like the contact card of whoever sent the message. The next click works as usual.',
      es: 'Con un menú abierto en un chat (el del mensaje, el ⋯ del chat o el + de adjuntar), un clic en cualquier otro lado ahora solo lo cierra, como en WhatsApp Web. Antes el mismo clic podía abrir también lo que había abajo, como la ficha de quien mandó el mensaje. El clic siguiente funciona como siempre.',
      pt: 'Com um menu aberto numa conversa (o da mensagem, o ⋯ da conversa ou o + de anexar), um clique em qualquer outro lugar agora só o fecha, como no WhatsApp Web. Antes o mesmo clique podia abrir também o que estava embaixo, como o cartão de quem mandou a mensagem. O clique seguinte funciona como sempre.',
    },
    {
      product: 'inbox',
      en: 'In WhatsApp chats, a click outside an open menu (message, chat ⋯ or attach) only closes it, as on WhatsApp Web, instead of also opening what was underneath.',
      es: 'En los chats de WhatsApp, un clic afuera de un menú abierto (el del mensaje, el ⋯ del chat o el de adjuntar) solo lo cierra, como en WhatsApp Web, en vez de abrir también lo que había abajo.',
      pt: 'Nas conversas do WhatsApp, um clique fora de um menu aberto (o da mensagem, o ⋯ da conversa ou o de anexar) só o fecha, como no WhatsApp Web, em vez de abrir também o que estava embaixo.',
    },
  ],
} satisfies ChangelogEntry;
