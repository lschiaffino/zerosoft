import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-22-2041-wa-delete-dialog',
  date: '2026-12-22',
  title: {
    en: 'Deleting a message works like WhatsApp Web',
    es: 'Borrar un mensaje funciona como en WhatsApp Web',
    pt: 'Apagar uma mensagem funciona como no WhatsApp Web',
  },
  items: [
    {
      product: 'groups',
      en: 'The message menu in Lines has a single Delete option, as on WhatsApp Web. It opens a dialog with Delete for me and, on your own message while it can still be done, Delete for everyone. Before, the menu listed both, and Delete for me removed the message with no question.',
      es: 'El menú del mensaje en Lines tiene una sola opción Borrar, como en WhatsApp Web. Abre un diálogo con Borrar para mí y, en un mensaje propio mientras se puede, Borrar para todos. Antes el menú mostraba las dos, y Borrar para mí sacaba el mensaje sin preguntar.',
      pt: 'O menu da mensagem no Lines tem uma opção só, Apagar, como no WhatsApp Web. Ela abre um diálogo com Apagar para mim e, numa mensagem sua enquanto ainda dá, Apagar para todos. Antes o menu mostrava as duas, e Apagar para mim tirava a mensagem sem perguntar.',
    },
    {
      product: 'inbox',
      en: 'The same Delete dialog in WhatsApp chats in Inbox. Delete for everyone used to run straight from the menu; now it asks first.',
      es: 'El mismo diálogo de Borrar en los chats de WhatsApp de Inbox. Borrar para todos se hacía directo desde el menú; ahora pregunta antes.',
      pt: 'O mesmo diálogo de Apagar nas conversas de WhatsApp do Inbox. Apagar para todos acontecia direto pelo menu; agora pergunta antes.',
    },
  ],
} satisfies ChangelogEntry;
