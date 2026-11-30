import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-11-29-1149-offline-files',
  date: '2026-11-29',
  title: {
    en: 'Lines and Inbox: photos, files and voice notes sent offline wait and go out on their own',
    es: 'Lines e Inbox: fotos, archivos y notas de voz mandados sin conexión esperan y salen solos',
    pt: 'Lines e Inbox: fotos, arquivos e notas de voz enviados sem conexão esperam e saem sozinhos',
  },
  items: [
    {
      product: 'groups',
      en: 'Without a connection, a photo, video, document or voice note goes to the queue like a text: it shows in the chat with the clock and its preview, and is saved in this browser so it survives a reload. When the connection is back it uploads and sends in order, once. You can delete it before it goes.',
      es: 'Sin conexión, una foto, un video, un documento o una nota de voz quedan en la cola como un texto: aparecen en el chat con el reloj y su vista previa, y se guardan en este navegador, así que sobreviven a recargar. Cuando vuelve la conexión se suben y salen en orden, una sola vez. Los podés borrar antes de que salgan.',
      pt: 'Sem conexão, uma foto, um vídeo, um documento ou uma nota de voz ficam na fila como um texto: aparecem na conversa com o relógio e a prévia, e ficam salvos neste navegador, então sobrevivem a recarregar. Quando a conexão volta eles sobem e saem em ordem, uma única vez. Você pode apagá-los antes de saírem.',
    },
    {
      product: 'inbox',
      en: 'The same in Inbox WhatsApp chats.',
      es: 'Lo mismo en los chats de WhatsApp de Inbox.',
      pt: 'O mesmo nas conversas de WhatsApp do Inbox.',
    },
  ],
} satisfies ChangelogEntry;
