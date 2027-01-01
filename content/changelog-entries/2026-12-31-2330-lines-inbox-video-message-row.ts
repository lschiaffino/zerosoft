import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-31-2330-lines-inbox-video-message-row',
  date: '2026-12-31',
  title: {
    en: 'The chat list says Video message for round videos',
    es: 'La lista de chats dice Mensaje de video en los videos redondos',
    pt: 'A lista de conversas diz Mensagem de vídeo nos vídeos redondos',
  },
  items: [
    {
      product: 'inbox',
      en: 'When the last thing in a chat is a video message (the round video you record by holding the camera in WhatsApp), the chat list shows the camera and Video message, as WhatsApp does. Before it said Video, the same as a normal video, and showed a square thumbnail.',
      es: 'Cuando lo último de un chat es un mensaje de video (el video redondo que se graba manteniendo apretada la cámara en WhatsApp), la lista de chats muestra la cámara y Mensaje de video, como WhatsApp. Antes decía Video, igual que un video común, y mostraba una miniatura cuadrada.',
      pt: 'Quando a última coisa de uma conversa é uma mensagem de vídeo (o vídeo redondo que se grava segurando a câmera no WhatsApp), a lista de conversas mostra a câmera e Mensagem de vídeo, como o WhatsApp. Antes dizia Vídeo, igual a um vídeo comum, e mostrava uma miniatura quadrada.',
    },
    {
      product: 'groups',
      en: 'Lines does the same: a chat whose last message is a video message says Video message in the list, also for the ones that arrived before this change.',
      es: 'Lines hace lo mismo: un chat cuyo último mensaje es un mensaje de video dice Mensaje de video en la lista, también los que llegaron antes de este cambio.',
      pt: 'O Lines faz o mesmo: uma conversa cuja última mensagem é uma mensagem de vídeo diz Mensagem de vídeo na lista, também as que chegaram antes desta mudança.',
    },
  ],
} satisfies ChangelogEntry;
