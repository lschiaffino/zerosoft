import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-31-1115-lines-inbox-viewer-star-forward',
  date: '2026-12-31',
  title: {
    en: 'Lines and Inbox: star and forward from the viewer',
    es: 'Lines e Inbox: destacar y reenviar desde el visor',
    pt: 'Lines e Inbox: favoritar e encaminhar pelo visualizador',
  },
  items: [
    {
      product: 'groups',
      en: 'The photo and video viewer has Star and Forward in its header, as in WhatsApp Web. Star keeps the viewer open and fills the star; Forward closes it and leaves that photo or video picked to forward.',
      es: 'El visor de fotos y videos tiene Destacar y Reenviar en la cabecera, como en WhatsApp Web. Destacar deja el visor abierto y llena la estrella; Reenviar lo cierra y deja esa foto o video elegido para reenviar.',
      pt: 'O visualizador de fotos e vídeos tem Favoritar e Encaminhar no cabeçalho, como no WhatsApp Web. Favoritar deixa o visualizador aberto e preenche a estrela; Encaminhar o fecha e deixa essa foto ou vídeo selecionado para encaminhar.',
    },
    {
      product: 'inbox',
      en: 'In WhatsApp chats, the photo and video viewer has Star and Forward.',
      es: 'En los chats de WhatsApp, el visor de fotos y videos tiene Destacar y Reenviar.',
      pt: 'Nas conversas do WhatsApp, o visualizador de fotos e vídeos tem Favoritar e Encaminhar.',
    },
  ],
} satisfies ChangelogEntry;
