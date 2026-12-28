import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-27-1935-wa-format-next-to-emoji',
  date: '2026-12-27',
  title: {
    en: 'Lines and Inbox: bold and italics next to an emoji or curly quotes',
    es: 'Lines e Inbox: negrita y cursiva pegadas a un emoji o a comillas',
    pt: 'Lines e Inbox: negrito e itálico colados em um emoji ou em aspas',
  },
  items: [
    {
      product: 'groups',
      en: 'Formatting right next to an emoji, like 👉*Promo*, or inside the curly quotes, ellipsis and dashes that phones type for you, like “*important*” or *wait*…, showed the asterisks instead of bold. Now it shows as WhatsApp does, in the message and in the chat list. Marks inside a word, like hola*mundo*, still stay as written.',
      es: 'El formato pegado a un emoji, como 👉*Promo*, o adentro de las comillas, los puntos suspensivos y las rayas que el teléfono escribe solo, como “*importante*” o *esperá*…, mostraba los asteriscos en vez de la negrita. Ahora se ve como en WhatsApp, en el mensaje y en la lista de chats. Las marcas adentro de una palabra, como hola*mundo*, siguen como se escribieron.',
      pt: 'A formatação colada em um emoji, como 👉*Promo*, ou dentro das aspas, reticências e travessões que o celular escreve sozinho, como “*importante*” ou *espera*…, mostrava os asteriscos em vez do negrito. Agora aparece como no WhatsApp, na mensagem e na lista de conversas. Marcas dentro de uma palavra, como hola*mundo*, continuam como foram escritas.',
    },
    {
      product: 'inbox',
      en: 'In WhatsApp chats, *bold*, _italics_ and ~strikethrough~ next to an emoji, curly quotes, an ellipsis or a dash now show formatted.',
      es: 'En los chats de WhatsApp, la *negrita*, la _cursiva_ y el ~tachado~ pegados a un emoji, a comillas, a puntos suspensivos o a una raya ahora se ven con formato.',
      pt: 'Nas conversas do WhatsApp, o *negrito*, o _itálico_ e o ~tachado~ colados em um emoji, em aspas, em reticências ou em um travessão agora aparecem formatados.',
    },
  ],
} satisfies ChangelogEntry;
