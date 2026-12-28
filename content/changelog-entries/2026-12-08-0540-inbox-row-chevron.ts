import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-08-inbox-row-chevron',
  date: '2026-12-08',
  title: {
    en: 'Inbox: the options arrow on each chat, like WhatsApp Web',
    es: 'Inbox: la flecha de opciones en cada chat, como WhatsApp Web',
    pt: 'Inbox: a seta de opções em cada conversa, como o WhatsApp Web',
  },
  items: [
    {
      product: 'inbox',
      en: 'Hovering a chat in the Inbox list shows the arrow at the bottom right, like WhatsApp Web and the Lines list. It opens the same options as a right click (archive, snooze, pin, mute, folders, info) next to the arrow, without covering it. Esc closes it and the focus goes back to the arrow.',
      es: 'Al pasar el mouse por un chat de la lista de Inbox aparece la flecha abajo a la derecha, como en WhatsApp Web y en la lista de Lines. Abre las mismas opciones que el clic derecho (archivar, posponer, fijar, silenciar, carpetas, info) al lado de la flecha, sin taparla. Esc lo cierra y el foco vuelve a la flecha.',
      pt: 'Ao passar o mouse por uma conversa na lista do Inbox aparece a seta embaixo à direita, como no WhatsApp Web e na lista do Lines. Ela abre as mesmas opções do clique direito (arquivar, adiar, fixar, silenciar, pastas, dados) ao lado da seta, sem cobri-la. Esc fecha e o foco volta para a seta.',
    },
  ],
} satisfies ChangelogEntry;
