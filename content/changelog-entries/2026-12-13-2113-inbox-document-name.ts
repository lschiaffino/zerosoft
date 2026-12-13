import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-13-2113-inbox-document-name',
  date: '2026-12-13',
  title: {
    en: 'Inbox: a document shows its file name in the chat list',
    es: 'Inbox: un documento muestra el nombre del archivo en la lista de chats',
    pt: 'Inbox: um documento mostra o nome do arquivo na lista de conversas',
  },
  items: [
    {
      product: 'inbox',
      en: 'When the last WhatsApp message of a chat is a document without a caption, the list shows its icon and the file name (informe.pdf), like WhatsApp Web and Lines. Before, it said only Document.',
      es: 'Cuando el último mensaje de WhatsApp de un chat es un documento sin texto, la lista muestra su ícono y el nombre del archivo (informe.pdf), como WhatsApp Web y Lines. Antes decía solo Documento.',
      pt: 'Quando a última mensagem de WhatsApp de uma conversa é um documento sem legenda, a lista mostra o ícone e o nome do arquivo (informe.pdf), como o WhatsApp Web e o Lines. Antes dizia só Documento.',
    },
  ],
} satisfies ChangelogEntry;
