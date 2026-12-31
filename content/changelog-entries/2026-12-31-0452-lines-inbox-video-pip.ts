import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-31-0452-lines-inbox-video-pip',
  date: '2026-12-31',
  title: {
    en: 'Lines and Inbox: watch a video in picture in picture',
    es: 'Lines e Inbox: mirar un video en imagen en imagen',
    pt: 'Lines e Inbox: assistir a um vídeo em imagem em imagem',
  },
  items: [
    {
      product: 'groups',
      en: 'A video open in the viewer has a picture in picture button, as in WhatsApp for desktop. The video moves to a small floating window, the viewer closes, and it keeps playing while you read and answer chats or open another one. Closing the window stops it. It works in Chrome, Edge and Safari.',
      es: 'Un video abierto en el visor tiene un botón de imagen en imagen, como en WhatsApp de escritorio. El video pasa a una ventanita flotante, el visor se cierra y sigue sonando mientras leés y respondés chats o abrís otro. Al cerrar la ventanita se para. Anda en Chrome, Edge y Safari.',
      pt: 'Um vídeo aberto no visualizador tem um botão de imagem em imagem, como no WhatsApp para desktop. O vídeo vai para uma janelinha flutuante, o visualizador fecha e ele continua tocando enquanto você lê e responde conversas ou abre outra. Ao fechar a janelinha ele para. Funciona no Chrome, no Edge e no Safari.',
    },
    {
      product: 'inbox',
      en: 'In WhatsApp chats, a video in the viewer can go to picture in picture and keeps playing while you move between chats.',
      es: 'En los chats de WhatsApp, un video del visor puede pasar a imagen en imagen y sigue sonando mientras pasás de un chat a otro.',
      pt: 'Nas conversas do WhatsApp, um vídeo do visualizador pode ir para imagem em imagem e continua tocando enquanto você passa de uma conversa para outra.',
    },
  ],
} satisfies ChangelogEntry;
