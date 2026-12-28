import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-28-0630-wa-enter-newline-phone',
  date: '2026-12-28',
  title: {
    en: 'Lines and Inbox: on a phone, Enter starts a new line',
    es: 'Lines e Inbox: en el teléfono, Enter hace un renglón nuevo',
    pt: 'Lines e Inbox: no celular, Enter começa uma nova linha',
  },
  items: [
    {
      product: 'groups',
      en: 'On a phone, the Enter key sent the message right away, so there was no way to write an address or a list on several lines. Now Enter starts a new line, as in the WhatsApp app, and the send button sends. On a computer Enter still sends and Shift+Enter starts a new line. With a keyboard attached to a tablet, ⌘ or Ctrl+Enter sends.',
      es: 'En el teléfono, la tecla Enter mandaba el mensaje en el acto, así que no había forma de escribir una dirección o una lista en varios renglones. Ahora Enter hace un renglón nuevo, como en la app de WhatsApp, y se manda con el botón de enviar. En la computadora Enter sigue mandando y Shift+Enter hace un renglón nuevo. Con un teclado conectado a una tablet, ⌘ o Ctrl+Enter manda.',
      pt: 'No celular, a tecla Enter enviava a mensagem na hora, então não dava para escrever um endereço ou uma lista em várias linhas. Agora Enter começa uma nova linha, como no app do WhatsApp, e o botão de enviar envia. No computador Enter continua enviando e Shift+Enter começa uma nova linha. Com um teclado conectado a um tablet, ⌘ ou Ctrl+Enter envia.',
    },
    {
      product: 'inbox',
      en: 'In WhatsApp chats on a phone, Enter starts a new line and the send button sends, as in the WhatsApp app.',
      es: 'En los chats de WhatsApp en el teléfono, Enter hace un renglón nuevo y se manda con el botón de enviar, como en la app de WhatsApp.',
      pt: 'Nas conversas do WhatsApp no celular, Enter começa uma nova linha e o botão de enviar envia, como no app do WhatsApp.',
    },
  ],
} satisfies ChangelogEntry;
