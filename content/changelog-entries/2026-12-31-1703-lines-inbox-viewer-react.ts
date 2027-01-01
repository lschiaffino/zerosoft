import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-31-1703-lines-inbox-viewer-react',
  date: '2026-12-31',
  title: {
    en: 'Lines and Inbox: react from the viewer',
    es: 'Lines e Inbox: reaccionar desde el visor',
    pt: 'Lines e Inbox: reagir pelo visualizador',
  },
  items: [
    {
      product: 'groups',
      en: 'The photo and video viewer has React in its header, as in WhatsApp Web: the quick emoji bar opens under the button and + opens every emoji. Picking one reacts without closing the viewer, the button shows your reaction and the same emoji removes it.',
      es: 'El visor de fotos y videos tiene Reaccionar en la cabecera, como en WhatsApp Web: la barra rápida de emojis se abre bajo el botón y + abre todos los emojis. Elegir uno reacciona sin cerrar el visor, el botón muestra tu reacción y el mismo emoji la quita.',
      pt: 'O visualizador de fotos e vídeos tem Reagir no cabeçalho, como no WhatsApp Web: a barra rápida de emojis abre sob o botão e + abre todos os emojis. Escolher um reage sem fechar o visualizador, o botão mostra sua reação e o mesmo emoji a remove.',
    },
    {
      product: 'inbox',
      en: 'In WhatsApp chats, you can react to a photo or video from the viewer.',
      es: 'En los chats de WhatsApp, se puede reaccionar a una foto o video desde el visor.',
      pt: 'Nas conversas do WhatsApp, dá para reagir a uma foto ou vídeo pelo visualizador.',
    },
  ],
} satisfies ChangelogEntry;
