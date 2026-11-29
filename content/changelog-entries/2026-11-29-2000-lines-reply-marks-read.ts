import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-11-29-2000-lines-reply-marks-read',
  date: '2026-11-29',
  title: {
    en: 'Lines: replying marks the chat as read',
    es: 'Lines: responder deja el chat leído',
    pt: 'Lines: responder deixa a conversa lida',
  },
  items: [
    {
      product: 'groups',
      en: 'When you reply in a chat, from Lines or from the phone, the chat is marked as read, like in WhatsApp and in Inbox. Before, the green counter and the "unread messages" line stayed above messages you had already answered. An old message from the phone that arrives late does not clear what came after it.',
      es: 'Cuando respondés en un chat, desde Lines o desde el teléfono, el chat queda leído, como en WhatsApp y en Inbox. Antes el contador verde y la línea de "mensajes no leídos" seguían arriba de mensajes que ya habías contestado. Un mensaje viejo del teléfono que llega tarde no borra lo que llegó después.',
      pt: 'Quando você responde numa conversa, pelo Lines ou pelo celular, a conversa fica lida, como no WhatsApp e no Inbox. Antes o contador verde e a linha de "mensagens não lidas" continuavam acima de mensagens que você já tinha respondido. Uma mensagem antiga do celular que chega atrasada não apaga o que chegou depois.',
    },
  ],
} satisfies ChangelogEntry;
