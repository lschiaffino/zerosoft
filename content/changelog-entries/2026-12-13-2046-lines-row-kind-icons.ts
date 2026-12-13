import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-13-2046-lines-row-kind-icons',
  date: '2026-12-13',
  title: {
    en: 'Lines: chat list icons for photos, files, locations, contacts and polls',
    es: 'Lines: íconos en la lista de chats para fotos, archivos, ubicaciones, contactos y encuestas',
    pt: 'Lines: ícones na lista de conversas para fotos, arquivos, localizações, contatos e enquetes',
  },
  items: [
    {
      product: 'groups',
      en: 'When the last message of a chat has no text, its row shows the icon of its kind, like WhatsApp Web and Inbox: photo, video, document with its name, sticker, location, contact and poll. A poll that arrives from WhatsApp shows its question; before, the row was empty.',
      es: 'Cuando el último mensaje de un chat no tiene texto, su fila muestra el ícono del tipo, como WhatsApp Web e Inbox: foto, video, documento con su nombre, sticker, ubicación, contacto y encuesta. Una encuesta que llega de WhatsApp muestra su pregunta; antes la fila quedaba vacía.',
      pt: 'Quando a última mensagem de uma conversa não tem texto, a linha mostra o ícone do tipo, como no WhatsApp Web e no Inbox: foto, vídeo, documento com o nome, figurinha, localização, contato e enquete. Uma enquete que chega do WhatsApp mostra a pergunta; antes a linha ficava vazia.',
    },
  ],
} satisfies ChangelogEntry;
