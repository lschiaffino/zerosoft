import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-25-1900-lines-inbox-long-chats-faster',
  date: '2026-12-25',
  title: {
    en: 'Lines and Inbox: long chats do less work when a message arrives',
    es: 'Lines e Inbox: los chats largos trabajan menos cuando entra un mensaje',
    pt: 'Lines e Inbox: conversas longas trabalham menos quando chega uma mensagem',
  },
  items: [
    {
      product: 'groups',
      en: 'With a long chat open, each new message made the browser redo the styles of the whole screen. Now it only works on the new message. The chat with the search panel at the side looks the same as before.',
      es: 'Con un chat largo abierto, cada mensaje nuevo hacía que el navegador volviera a calcular los estilos de toda la pantalla. Ahora solo trabaja sobre el mensaje nuevo. El chat con la búsqueda al costado se ve igual que antes.',
      pt: 'Com uma conversa longa aberta, cada mensagem nova fazia o navegador recalcular os estilos da tela inteira. Agora ele só trabalha na mensagem nova. A conversa com a busca ao lado continua igual.',
    },
    {
      product: 'inbox',
      en: 'The same change applies to WhatsApp chats in Inbox.',
      es: 'El mismo cambio vale para los chats de WhatsApp en Inbox.',
      pt: 'A mesma mudança vale para as conversas de WhatsApp no Inbox.',
    },
  ],
} satisfies ChangelogEntry;
